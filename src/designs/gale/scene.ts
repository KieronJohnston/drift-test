// Gale scene: wind streaks over a deep-slate sky with tumbling paper scraps, beat-synced gusts,
// pointer parallax, a distinct wind pattern per page (morphing between pages) and a big gust
// sweeping left -> right on every route change.
//
// Performance design (see scene-shaders.ts for the GPU side):
// - The sky (gradient, clouds, light band) renders into a 1/4..1/2 resolution target only every
//   2-4 frames and is upscaled with one texture fetch per pixel; clouds come from a noise texture
//   baked once at mount instead of per-pixel nested fbm.
// - No MSAA, no depth buffer, DPR per quality level; thin streaks are alpha-feathered quads with
//   a minimum on-screen width.
// - Streaks and scraps are laid out in screen space so none are wasted off screen; all motion
//   (flow, spiral, flutter, tumbling) runs in the vertex shader from static instance attributes,
//   so the CPU only writes ~40 uniforms a frame and never allocates in the loop.
// - Paused while the tab is hidden; capped to 30fps when idle, on Low, or with reduced motion;
//   steps quality down automatically if frames stay slow.
import * as THREE from 'three';
import type { SceneSignals, WindQuality } from '../types';
import { BLIT_FRAG, FLAKE_FRAG, FLAKE_VERT, FULLSCREEN_VERT, SKY_FRAG, STREAK_FRAG, STREAK_VERT } from './scene-shaders';
import { NP, P, presetFor } from './scene-presets';

const UNIT = 1.25; // normalised screen units per second at wind speed 1
const FOV = 50;
const MAX_STREAKS = 2200;
const MAX_FLAKES = 60;
const VORTEX_NDC_X = -0.42; // the now-playing cover sits centre-left
const VORTEX_NDC_Y = 0.04;

interface QualityLevel {
  name: WindQuality;
  dpr: (d: number) => number;
  streaks: number;
  flakes: number;
  skyScale: number; // sky render-target resolution relative to the canvas
  skyEvery: number; // re-render the sky every N frames
  alphaComp: number; // fewer streaks -> each a little brighter
  cap: number; // fps cap (0 = display rate)
}
const LEVELS: QualityLevel[] = [
  { name: 'low', dpr: (d) => Math.max(0.75, Math.min(1, d * 0.75)), streaks: 600, flakes: 18, skyScale: 0.25, skyEvery: 4, alphaComp: 1.4, cap: 30 },
  { name: 'medium', dpr: (d) => Math.min(d, 1), streaks: 1400, flakes: 40, skyScale: 0.35, skyEvery: 3, alphaComp: 1.12, cap: 0 },
  { name: 'high', dpr: (d) => Math.min(d, 1.5), streaks: MAX_STREAKS, flakes: MAX_FLAKES, skyScale: 0.5, skyEvery: 2, alphaComp: 1, cap: 0 },
];
const levelIndex = (q: WindQuality) => (q === 'high' ? 2 : q === 'medium' ? 1 : 0);

// ---------- one-off resources ----------

function hash3(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Tileable 4-octave value-noise fbm in R, G, B (different seeds), normalised to 0..1. */
function bakeNoise(size: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const tmp = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let c = 0; c < 3; c++) {
    let mn = Infinity, mx = -Infinity;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let v = 0, amp = 0.5;
        for (let o = 0; o < 4; o++) {
          const period = 4 << o; // lattice cells across the tile; all divide the tile -> seamless
          const fx = (x / size) * period, fy = (y / size) * period;
          const ix = Math.floor(fx), iy = Math.floor(fy);
          const ux = smooth(fx - ix), uy = smooth(fy - iy);
          const x0 = ix % period, x1 = (ix + 1) % period, y0 = iy % period, y1 = (iy + 1) % period;
          const s = c * 17 + o;
          const a = hash3(x0, y0, s), b = hash3(x1, y0, s), d = hash3(x0, y1, s), e = hash3(x1, y1, s);
          v += amp * ((a + (b - a) * ux) * (1 - uy) + (d + (e - d) * ux) * uy);
          amp *= 0.5;
        }
        tmp[y * size + x] = v;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    const k = 255 / Math.max(1e-6, mx - mn);
    for (let i = 0; i < size * size; i++) data[i * 4 + c] = Math.round((tmp[i] - mn) * k);
  }
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 255;
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A–Z in an 8x4 atlas of 64px cells, white on black, slanted like the Gale UI. */
function makeGlyphAtlas(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#fff';
    g.font = '800 44px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 26; i++) {
      g.setTransform(1, 0, -0.2, 1, (i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34);
      g.fillText(String.fromCharCode(65 + i), 0, 0);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function buildStreaks(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const seed = new Float32Array(MAX_STREAKS * 4);
  const params = new Float32Array(MAX_STREAKS * 4);
  const misc = new Float32Array(MAX_STREAKS * 4);
  for (let i = 0; i < MAX_STREAKS; i++) {
    const depth = Math.random();
    const j = i * 4;
    seed[j] = Math.random();
    seed[j + 1] = Math.random() * 2 - 1;
    seed[j + 2] = depth;
    seed[j + 3] = Math.random() < 0.5 ? -1 : 1;
    params[j] = (0.6 + Math.random() * 1.0) * (0.55 + depth * 0.8); // nearer = faster (parallax)
    params[j + 1] = 0.12 + Math.random() * 0.3;
    params[j + 2] = 0.002 + Math.random() * 0.005;
    params[j + 3] = 0.2 + Math.random() * 0.6;
    misc[j] = Math.random() < 0.25 ? 1 : Math.random() * 0.5;
    misc[j + 1] = Math.random() < 0.14 ? 1 : 0;
    misc[j + 2] = Math.random();
    misc[j + 3] = Math.random();
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
  geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 4));
  geo.instanceCount = MAX_STREAKS;
  return geo;
}

function buildFlakes(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const seed = new Float32Array(MAX_FLAKES * 4);
  const spin = new Float32Array(MAX_FLAKES * 4);
  const misc = new Float32Array(MAX_FLAKES * 4);
  const look = new Float32Array(MAX_FLAKES * 4);
  for (let i = 0; i < MAX_FLAKES; i++) {
    const j = i * 4;
    const m = i % 5;
    const kind = m === 1 || m === 3 ? 2 : m === 4 ? 1 : 0; // any prefix keeps the paper/leaf/glyph mix
    seed[j] = Math.random();
    seed[j + 1] = Math.random() * 2 - 1;
    seed[j + 2] = Math.random();
    seed[j + 3] = Math.random() < 0.5 ? -1 : 1;
    // letters wobble mostly around the view axis so they stay legible; paper tumbles freely
    let ax = Math.random() * 2 - 1, ay = Math.random() * 2 - 1, az = Math.random() * 2 - 1;
    if (kind === 2) { ax *= 0.45; ay *= 0.45; az = 1; }
    const al = Math.hypot(ax, ay, az) || 1;
    spin[j] = ax / al;
    spin[j + 1] = ay / al;
    spin[j + 2] = az / al;
    spin[j + 3] = (kind === 2 ? 0.6 : 1.4) * (0.5 + Math.random()) * (Math.random() < 0.5 ? -1 : 1);
    misc[j] = Math.random() * Math.PI * 2;
    misc[j + 1] = 0.8 + Math.random() * 1.6;
    misc[j + 2] = kind === 2 ? 0.45 + Math.random() * 0.5 : 0.6 + Math.random() * 0.9;
    misc[j + 3] = kind;
    look[j] = Math.floor(Math.random() * 26);
    const r = Math.random();
    look[j + 1] = r < 0.5 ? 0 : r < 0.75 ? 1 : 2;
    look[j + 2] = 0.45 + Math.random() * 0.5;
    look[j + 3] = Math.random();
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
  geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 4));
  geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
  geo.instanceCount = MAX_FLAKES;
  return geo;
}

// ---------- scene ----------

export function mountGaleScene(canvas: HTMLCanvasElement, getSignals: () => SceneSignals): () => void {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
  } catch (e) {
    console.warn('Gale: WebGL unavailable', e);
    return () => {};
  }
  renderer.autoClear = false; // every pass covers the whole target
  renderer.setClearColor(0x07121c, 1);

  const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceMq.matches;

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(0, 0, 10);
  const lookTarget = new THREE.Vector3(0, 0, -12);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  // --- sky: low-res render target, refreshed every few frames ---
  const noiseTex = bakeNoise(256);
  const skyTarget = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const skyU = {
    uNoise: { value: noiseTex }, uAspect: { value: 1 }, uDrift: { value: new THREE.Vector2() },
    uGust: { value: 0 }, uBand: { value: 1 }, uBandAngle: { value: 0.22 },
    uGlow: { value: 0 }, uGlowPos: { value: new THREE.Vector2() }, uCloud: { value: 1 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: SKY_FRAG, uniforms: skyU, depthTest: false, depthWrite: false,
  });
  const skyScene = new THREE.Scene();
  const skyMesh = new THREE.Mesh(quadGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyScene.add(skyMesh);

  const scene = new THREE.Scene();
  const blitMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: BLIT_FRAG, uniforms: { tSky: { value: skyTarget.texture } },
    depthTest: false, depthWrite: false,
  });
  const blit = new THREE.Mesh(quadGeo, blitMat);
  blit.frustumCulled = false;
  blit.renderOrder = -1;
  scene.add(blit);

  // --- shared flow uniforms (same objects referenced by both materials) ---
  const flowU = {
    uAngle: { value: 0.24 }, uCross: { value: 0 }, uSplit: { value: 0 }, uConverge: { value: 0 },
    uVortex: { value: 0 }, uTurns: { value: 1.4 }, uVortexC: { value: new THREE.Vector2() }, uVortexR: { value: 0.22 },
    uR: { value: 2 }, uL: { value: 4.5 }, uAspect: { value: 1 }, uTanHalf: { value: tanHalf },
    uGust: { value: 0 }, uGustPos: { value: -2 }, uRGust: { value: 0 }, uRGustPos: { value: -2 },
    uPulse: { value: 0 }, uBeatK: { value: 1 },
  };

  // --- streaks: 6-segment strips so they can bend along the spiral ---
  const streakBase = new THREE.PlaneGeometry(1, 1, 6, 1);
  streakBase.translate(-0.5, 0, 0); // x in [-1, 0]: tail behind head
  const streakGeo = buildStreaks(streakBase);
  const streakU = {
    ...flowU,
    uTravel: { value: 0 }, uStretch: { value: 1 }, uLen: { value: 1 }, uWidth: { value: 1 }, uAlpha: { value: 1 },
    uDensity: { value: 1 }, uBars: { value: 0 }, uBarTime: { value: 0 }, uLayers: { value: 0 }, uTintK: { value: 1 },
    uPx: { value: 0.002 },
  };
  const streakMat = new THREE.ShaderMaterial({
    vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, uniforms: streakU,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const streaks = new THREE.Mesh(streakGeo, streakMat);
  streaks.frustumCulled = false;
  streaks.renderOrder = 0;
  scene.add(streaks);

  // --- paper scraps, leaves and letter flakes ---
  const flakeBase = new THREE.PlaneGeometry(1, 1);
  const flakeGeo = buildFlakes(flakeBase);
  const glyphTex = makeGlyphAtlas();
  const flakeU = {
    ...flowU,
    uTravel: { value: 0 }, uSpinT: { value: 0 }, uTime: { value: 0 }, uFlutter: { value: 1 },
    uScrapAmt: { value: 1 }, uGlyphAmt: { value: 0 }, uScrapScale: { value: 1 }, uOpacity: { value: 0.8 },
    uGlyphs: { value: glyphTex },
  };
  const flakeMat = new THREE.ShaderMaterial({
    vertexShader: FLAKE_VERT, fragmentShader: FLAKE_FRAG, uniforms: flakeU,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  const flakes = new THREE.Mesh(flakeGeo, flakeMat);
  flakes.frustumCulled = false;
  flakes.renderOrder = 1;
  scene.add(flakes);

  // --- quality ---
  let userLevel = levelIndex(getSignals().quality);
  let autoCap = 2; // auto-downgrade ceiling (never above the user's choice)
  let level = -1;
  let q = LEVELS[2];
  let dpr = 1;
  let skyDirty = true;

  const resize = () => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    skyTarget.setSize(Math.max(1, Math.round(w * dpr * q.skyScale)), Math.max(1, Math.round(h * dpr * q.skyScale)));
    const R = Math.hypot(aspect, 1) * 1.08;
    flowU.uAspect.value = aspect;
    flowU.uR.value = R;
    flowU.uL.value = R * 2.24;
    flowU.uVortexC.value.set(VORTEX_NDC_X * aspect, VORTEX_NDC_Y);
    streakU.uPx.value = 2 / (h * dpr);
    skyU.uAspect.value = aspect;
    skyU.uGlowPos.value.set(VORTEX_NDC_X * aspect * 0.5, VORTEX_NDC_Y * 0.5);
    skyDirty = true;
  };

  // rolling frame-time window for auto-downgrade: 0.5s buckets, 4 slow buckets in a row = ~2s
  let bucketFrames = 0, bucketTime = 0, slowBuckets = 0, measureFrom = 0;
  const resetMeasure = (now: number, warmup: number) => {
    bucketFrames = 0; bucketTime = 0; slowBuckets = 0; measureFrom = now + warmup;
  };

  const applyLevel = (lvl: number, now: number) => {
    level = lvl;
    q = LEVELS[lvl];
    dpr = q.dpr(window.devicePixelRatio || 1);
    streakGeo.instanceCount = reduced ? Math.min(q.streaks, 600) : q.streaks;
    flakeGeo.instanceCount = reduced ? Math.min(q.flakes, 18) : q.flakes;
    resize();
    resetMeasure(now, 1000);
  };

  // --- route state: current blended preset, morphing from -> to ---
  const cur = new Float32Array(NP);
  const from = new Float32Array(NP);
  let to = presetFor(getSignals().route);
  cur.set(to);
  from.set(to);
  let curRoute = getSignals().route;
  let lastRouteAt = getSignals().routeChangedAt;
  let morphStart = 0, morphDur = 1, morphing = false;
  let gustStart = 0, gustDur = 1, routeGustOn = false;

  // --- motion state ---
  let raf = 0;
  let lost = false;
  let lastRender = 0;
  let frameNo = 0;
  let elapsed = 0;
  let travel = 0, scrapTravel = 0, spinT = 0, barTime = 0, driftX = 0, driftY = 0;
  let speed = 0.25;
  let gust = 0, gustPos = -2;
  let pulse = 0;
  let lastBeat = -1;
  let camX = 0, camY = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (lost) return;
    const s = getSignals();

    // quality: user's choice (live) capped by auto-downgrade
    const ul = levelIndex(s.quality);
    if (ul !== userLevel) { userLevel = ul; autoCap = 2; }
    const want = Math.min(userLevel, autoCap);
    if (want !== level) applyLevel(want, now);

    // route change -> morph to the new page's preset and fire a gust
    if (s.routeChangedAt !== lastRouteAt || s.route !== curRoute) {
      const at = s.routeChangedAt !== lastRouteAt && s.routeChangedAt > 0 ? s.routeChangedAt : now;
      lastRouteAt = s.routeChangedAt;
      curRoute = s.route;
      const dur = s.routeRapid ? 220 : Math.max(150, s.transitionMs || 450);
      from.set(cur);
      to = presetFor(s.route);
      morphStart = at; morphDur = dur; morphing = true;
      if (!reduced && !s.routeRapid) { gustStart = at; gustDur = dur; routeGustOn = true; }
    }

    const idle = !s.isPlaying && !morphing && !routeGustOn && gust < 0.02;
    const cap = reduced || idle ? 30 : q.cap;
    if (cap && lastRender && now - lastRender < 1000 / cap - 4) return;
    const interval = lastRender ? now - lastRender : 16.7;
    lastRender = now;
    const dt = Math.min(0.05, interval / 1000);
    elapsed += dt;
    frameNo++;

    // auto-downgrade: effective fps below ~45 (or 75% of a 30fps cap) for ~2s, outside transitions
    if (now >= measureFrom && !morphing && !routeGustOn && interval < 250) {
      bucketFrames++;
      bucketTime += interval;
      if (bucketTime >= 500) {
        const fps = (bucketFrames * 1000) / bucketTime;
        slowBuckets = fps < (cap ? cap * 0.75 : 45) ? slowBuckets + 1 : 0;
        bucketFrames = 0; bucketTime = 0;
        if (slowBuckets >= 4 && level > 0) {
          autoCap = level - 1;
          console.info(`Gale: wind running at ~${Math.round(fps)}fps, lowering quality to ${LEVELS[autoCap].name}`);
          applyLevel(autoCap, now);
        }
      }
    } else if (interval >= 250 || morphing || routeGustOn) {
      bucketFrames = 0; bucketTime = 0; slowBuckets = 0;
    }

    // morph the page preset (smootherstep over transitionMs)
    if (morphing) {
      const k = Math.min(1, Math.max(0, (now - morphStart) / morphDur));
      const e = k * k * k * (k * (k * 6 - 15) + 10);
      for (let i = 0; i < NP; i++) cur[i] = from[i] + (to[i] - from[i]) * e;
      if (k >= 1) morphing = false;
    }
    // route gust: sweeps left -> right, peaks mid-transition, done by transitionMs
    let routeEnv = 0, routeFront = -2;
    if (routeGustOn) {
      const k = (now - gustStart) / gustDur;
      if (k >= 1 || reduced) routeGustOn = false;
      else if (k > 0) {
        routeEnv = Math.pow(Math.sin(Math.PI * k), 1.5);
        routeFront = -1.5 + 3 * k;
      }
    }

    // wind speed: tempo + energy while playing, a breeze when paused, shaped by the page
    const tempoF = Math.min(1.8, Math.max(0.55, s.tempo / 110));
    let target = (s.isPlaying ? (0.55 + s.energy * 1.25) * tempoF : 0.2) * cur[P.speed];
    if (reduced) target *= 0.12;
    speed += (target - speed) * Math.min(1, dt * 1.6);
    const boost = speed + routeEnv * 2.2;
    travel += dt * boost * UNIT;
    scrapTravel += dt * boost * UNIT * cur[P.scrapSpeed];
    spinT += dt * (reduced ? 0.15 : 0.4 + speed * 0.8) * cur[P.spin];
    barTime += dt / 6;
    // clouds drift with the wind (integrated, so a page's new angle never jumps them)
    driftX += dt * boost * UNIT * 0.0025 * (0.6 + Math.abs(Math.cos(cur[P.angle])) * 0.4);
    driftY += dt * boost * UNIT * 0.0025 * (0.22 + Math.sin(cur[P.angle]) * 0.5);

    // beats: a pulse every beat, a gust sweeping through every 4th beat
    if (s.isPlaying && !reduced && s.tempo > 0) {
      const beat = Math.floor((s.positionMs / 1000) * (s.tempo / 60));
      if (beat !== lastBeat) {
        const step = beat - lastBeat;
        if (lastBeat >= 0 && step > 0 && step <= 2) {
          pulse = 0.25 + s.energy * 0.35;
          if (beat % 4 === 0) { gust = 0.6 + s.energy * 0.6; gustPos = -1.6; }
        }
        lastBeat = beat;
      }
    } else {
      lastBeat = -1;
    }
    pulse *= Math.exp(-dt * 6);
    gustPos += dt * (1.8 + speed * 0.8);
    if (gustPos > 1.6) gust *= Math.exp(-dt * 8);
    gust *= Math.exp(-dt * 0.9);
    if (reduced) { gust = 0; pulse = 0; }

    // uniforms (no allocation)
    flowU.uAngle.value = cur[P.angle];
    flowU.uCross.value = cur[P.cross];
    flowU.uSplit.value = cur[P.split];
    flowU.uConverge.value = cur[P.converge];
    flowU.uVortex.value = cur[P.vortex];
    flowU.uTurns.value = cur[P.turns];
    flowU.uGust.value = gust;
    flowU.uGustPos.value = gustPos;
    flowU.uRGust.value = routeEnv;
    flowU.uRGustPos.value = routeFront;
    flowU.uPulse.value = pulse;
    flowU.uBeatK.value = cur[P.beat];

    streakU.uTravel.value = travel;
    streakU.uStretch.value = 0.55 + Math.min(1.6, speed) * 0.75;
    streakU.uLen.value = cur[P.len];
    streakU.uWidth.value = cur[P.width];
    streakU.uAlpha.value = cur[P.alpha] * q.alphaComp;
    streakU.uDensity.value = cur[P.density];
    streakU.uBars.value = cur[P.bars];
    streakU.uBarTime.value = barTime;
    streakU.uLayers.value = cur[P.layers];
    streakU.uTintK.value = cur[P.tint];

    flakeU.uTravel.value = scrapTravel;
    flakeU.uSpinT.value = spinT;
    flakeU.uTime.value = elapsed;
    flakeU.uFlutter.value = cur[P.flutter] * (reduced ? 0.3 : 1);
    flakeU.uScrapAmt.value = cur[P.scrapAmt];
    flakeU.uGlyphAmt.value = cur[P.glyphAmt];
    flakeU.uScrapScale.value = cur[P.scrapScale];

    // camera: slight roll plus pointer parallax, with a tiny sway
    const par = reduced ? 0.3 : 1;
    const t = elapsed;
    camX += (s.pointerX * 1.4 * par - camX) * Math.min(1, dt * 2.5);
    camY += (s.pointerY * 0.9 * par - camY) * Math.min(1, dt * 2.5);
    camera.position.set(camX + Math.sin(t * 0.21) * 0.25 * par, camY + Math.cos(t * 0.17) * 0.18 * par, 10);
    camera.lookAt(lookTarget);
    camera.rotateZ(-0.05 + Math.sin(t * 0.13) * 0.012 * par);

    // sky: only every few frames into the small target
    const every = reduced ? q.skyEvery * 2 : q.skyEvery;
    if (skyDirty || frameNo % every === 0) {
      skyDirty = false;
      skyU.uDrift.value.set(driftX % 10, driftY % 10);
      skyU.uGust.value = Math.max(gust, routeEnv);
      skyU.uBand.value = cur[P.band];
      skyU.uBandAngle.value = cur[P.bandAngle];
      skyU.uGlow.value = cur[P.glow] * (1 + pulse * cur[P.beat] * 0.6);
      skyU.uCloud.value = cur[P.cloud];
      renderer.setRenderTarget(skyTarget);
      renderer.render(skyScene, camera);
      renderer.setRenderTarget(null);
    }
    renderer.render(scene, camera);
  };

  const start = () => {
    if (!raf && !lost && !document.hidden) {
      lastRender = 0;
      resetMeasure(performance.now(), 1000);
      raf = requestAnimationFrame(frame);
    }
  };
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };

  const onResize = () => resize();
  const onVis = () => { if (document.hidden) stop(); else start(); };
  const onReduce = () => {
    reduced = reduceMq.matches;
    level = -1; // re-apply counts for the new motion preference
  };
  const onLost = (e: Event) => { e.preventDefault(); lost = true; stop(); };
  const onRestored = () => { lost = false; skyDirty = true; start(); };

  applyLevel(Math.min(userLevel, autoCap), performance.now());
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVis);
  reduceMq.addEventListener('change', onReduce);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  start();

  return () => {
    stop();
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVis);
    reduceMq.removeEventListener('change', onReduce);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    quadGeo.dispose();
    skyMat.dispose();
    blitMat.dispose();
    skyTarget.dispose();
    noiseTex.dispose();
    streakBase.dispose();
    streakGeo.dispose();
    streakMat.dispose();
    flakeBase.dispose();
    flakeGeo.dispose();
    flakeMat.dispose();
    glyphTex.dispose();
    renderer.dispose();
  };
}
