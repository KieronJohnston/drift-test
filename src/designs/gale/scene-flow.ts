// Gale · Flow scene: the Gale sky, scraps, per-page currents, gusts and beat reactivity, but the
// wind is drawn as cartoon swirl lines: long ribbon strokes that undulate along the flow and
// curl into little spirals at their ends, drawing themselves in and erasing as they travel.
//
// Performance design (shared with scene.ts, see flow-shaders.ts for the ribbons):
// - Low-res sky target refreshed every 2-4 frames, upscaled with one fetch per pixel, clouds
//   from a noise texture baked once at mount.
// - No MSAA, no depth buffer, DPR per quality; ribbons are alpha-feathered strips with a
//   minimum on-screen width, few (<= 240) and thin, so overdraw stays low.
// - One shared 48-segment strip, instanced; every stroke's path, wave, curl, draw-on window and
//   respawn runs in the vertex shader from static attributes. The CPU writes ~50 uniforms a
//   frame and never allocates in the loop.
// - Paused while hidden; 30fps cap when idle, on Low, or with reduced motion; auto-downgrade
//   when frames stay slow.
import * as THREE from 'three';
import type { SceneSignals, WindQuality } from '../types';
import { BLIT_FRAG, FLAKE_FRAG, FLAKE_VERT, FULLSCREEN_VERT, SKY_FRAG } from './scene-shaders';
import { NP, P, presetFor } from './scene-presets';
import { RIBBON_FRAG, RIBBON_VERT } from './flow-shaders';
import { NS, S, swirlFor } from './flow-presets';
import { MAX_FLAKES, bakeNoise, buildFlakes, makeGlyphAtlas } from './flow-common';

const UNIT = 1.25; // normalised screen units per second at wind speed 1
const FOV = 50;
const SEGMENTS = 48; // segments per ribbon strip (curls need the resolution)
const MAX_RIBBONS = 240;
const VORTEX_NDC_X = -0.42; // the now-playing cover sits centre-left
const VORTEX_NDC_Y = 0.04;

interface QualityLevel {
  name: WindQuality;
  dpr: (d: number) => number;
  ribbons: number;
  flakes: number;
  skyScale: number;
  skyEvery: number;
  alphaComp: number;
  cap: number;
}
const LEVELS: QualityLevel[] = [
  { name: 'low', dpr: (d) => Math.max(0.75, Math.min(1, d * 0.75)), ribbons: 56, flakes: 18, skyScale: 0.25, skyEvery: 4, alphaComp: 1.25, cap: 30 },
  { name: 'medium', dpr: (d) => Math.min(d, 1), ribbons: 120, flakes: 40, skyScale: 0.35, skyEvery: 3, alphaComp: 1.1, cap: 0 },
  { name: 'high', dpr: (d) => Math.min(d, 1.5), ribbons: MAX_RIBBONS, flakes: MAX_FLAKES, skyScale: 0.5, skyEvery: 2, alphaComp: 1, cap: 0 },
];
const levelIndex = (q: WindQuality) => (q === 'high' ? 2 : q === 'medium' ? 1 : 0);

/** Per-stroke seeds. Kinds are assigned by index so any prefix (lower quality) keeps the mix:
 *  every 10th stroke is a gust stroke (only drawn by gust fronts), every 12th a bright hero. */
function buildRibbons(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const seed = new Float32Array(MAX_RIBBONS * 4);
  const shape = new Float32Array(MAX_RIBBONS * 4);
  const curl = new Float32Array(MAX_RIBBONS * 4);
  const misc = new Float32Array(MAX_RIBBONS * 4);
  const R = Math.random;
  for (let i = 0; i < MAX_RIBBONS; i++) {
    const j = i * 4;
    const kind = i % 10 === 9 ? 2 : i % 12 === 4 ? 1 : 0;
    // three depth layers; heroes and gust strokes sit in the nearest one
    const layer = kind > 0 ? 2 : Math.floor(R() * 3);
    const depth = (layer + 0.2 + R() * 0.6) / 3;
    seed[j] = R();
    seed[j + 1] = depth;
    seed[j + 2] = R() < 0.5 ? -1 : 1;
    seed[j + 3] = R();
    shape[j] = (0.7 + R() * 0.6) * (0.55 + depth * 0.7); // nearer = faster (parallax)
    if (kind === 1) {
      shape[j + 1] = 0.8 + R() * 0.5;
      shape[j + 2] = 0.014 + R() * 0.004;
      shape[j + 3] = 0.9;
    } else if (kind === 2) {
      shape[j + 1] = 1.0 + R() * 0.7;
      shape[j + 2] = 0.009 + R() * 0.004;
      shape[j + 3] = 0.8;
    } else {
      shape[j + 1] = 0.35 + R() * 0.5;
      shape[j + 2] = 0.006 + R() * 0.006;
      shape[j + 3] = 0.35 + R() * 0.4;
    }
    curl[j] = 1 + R() * 0.6; // end turns (x page turnK, clamped to 1.75)
    curl[j + 1] = kind !== 2 && R() < 0.3 ? 0.8 + R() * 0.5 : 0; // some curl at the start too
    curl[j + 2] = kind === 1 ? 0.07 + R() * 0.03 : kind === 2 ? 0.05 + R() * 0.02 : 0.035 + R() * 0.04;
    curl[j + 3] = kind > 0 ? 0 : R() * 0.85; // curl threshold vs the page's curl amount
    misc[j] = kind === 1 ? 1 : R() < 0.25 ? 1 : R() * 0.5;
    misc[j + 1] = kind === 0 && R() < 0.2 ? 1 : 0;
    misc[j + 2] = kind === 1 ? R() * 0.3 : R();
    misc[j + 3] = kind;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
  geo.setAttribute('aCurl', new THREE.InstancedBufferAttribute(curl, 4));
  geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 4));
  geo.instanceCount = MAX_RIBBONS;
  return geo;
}

export function mountGaleFlowScene(canvas: HTMLCanvasElement, getSignals: () => SceneSignals): () => void {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
  } catch (e) {
    console.warn('Gale Flow: WebGL unavailable', e);
    return () => {};
  }
  renderer.autoClear = false;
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

  // --- swirl ribbons: one shared strip, x in [0, 1] tail -> head, y in [-0.5, 0.5] across ---
  const ribbonBase = new THREE.PlaneGeometry(1, 1, SEGMENTS, 1);
  ribbonBase.translate(0.5, 0, 0);
  const ribbonGeo = buildRibbons(ribbonBase);
  const ribbonU = {
    ...flowU,
    uTravel: { value: 0 }, uLen: { value: 1 }, uWidth: { value: 1 }, uAlpha: { value: 1 },
    uDensity: { value: 1 }, uBars: { value: 0 }, uBarTime: { value: 0 }, uLayers: { value: 0 }, uTintK: { value: 1 },
    uPx: { value: 0.002 },
    uCurl: { value: 0.85 }, uCurlR: { value: 1 }, uTurnK: { value: 1 }, uWaveAmp: { value: 1 }, uWaveFreq: { value: 1 },
    uBraid: { value: 0 }, uLife: { value: 1 },
    uSweep: { value: 0 }, uSweepPos: { value: -2 }, uSweepSeed: { value: 0 },
  };
  const ribbonMat = new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, uniforms: ribbonU,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const ribbons = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbons.frustumCulled = false;
  ribbons.renderOrder = 0;
  scene.add(ribbons);

  // --- paper scraps, leaves and letter flakes (straight Gale shaders, same flow field) ---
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
  let autoCap = 2;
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
    ribbonU.uPx.value = 2 / (h * dpr);
    skyU.uAspect.value = aspect;
    skyU.uGlowPos.value.set(VORTEX_NDC_X * aspect * 0.5, VORTEX_NDC_Y * 0.5);
    skyDirty = true;
  };

  let bucketFrames = 0, bucketTime = 0, slowBuckets = 0, measureFrom = 0;
  const resetMeasure = (now: number, warmup: number) => {
    bucketFrames = 0; bucketTime = 0; slowBuckets = 0; measureFrom = now + warmup;
  };

  const applyLevel = (lvl: number, now: number) => {
    level = lvl;
    q = LEVELS[lvl];
    dpr = q.dpr(window.devicePixelRatio || 1);
    ribbonGeo.instanceCount = reduced ? Math.min(q.ribbons, 56) : q.ribbons;
    flakeGeo.instanceCount = reduced ? Math.min(q.flakes, 18) : q.flakes;
    resize();
    resetMeasure(now, 1000);
  };

  // --- route state: flow preset + swirl preset, both morphing from -> to ---
  const cur = new Float32Array(NP);
  const from = new Float32Array(NP);
  const sCur = new Float32Array(NS);
  const sFrom = new Float32Array(NS);
  let to = presetFor(getSignals().route);
  let sTo = swirlFor(getSignals().route);
  cur.set(to);
  from.set(to);
  sCur.set(sTo);
  sFrom.set(sTo);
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
  let sweepSeed = 0;
  let camX = 0, camY = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (lost) return;
    const s = getSignals();

    const ul = levelIndex(s.quality);
    if (ul !== userLevel) { userLevel = ul; autoCap = 2; }
    const want = Math.min(userLevel, autoCap);
    if (want !== level) applyLevel(want, now);

    // route change -> morph to the new page's presets and fire a gust
    if (s.routeChangedAt !== lastRouteAt || s.route !== curRoute) {
      const at = s.routeChangedAt !== lastRouteAt && s.routeChangedAt > 0 ? s.routeChangedAt : now;
      lastRouteAt = s.routeChangedAt;
      curRoute = s.route;
      const dur = s.routeRapid ? 220 : Math.max(150, s.transitionMs || 450);
      from.set(cur);
      sFrom.set(sCur);
      to = presetFor(s.route);
      sTo = swirlFor(s.route);
      morphStart = at; morphDur = dur; morphing = true;
      if (!reduced && !s.routeRapid) { gustStart = at; gustDur = dur; routeGustOn = true; sweepSeed = (sweepSeed + 1) % 997; }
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
          console.info(`Gale Flow: wind running at ~${Math.round(fps)}fps, lowering quality to ${LEVELS[autoCap].name}`);
          applyLevel(autoCap, now);
        }
      }
    } else if (interval >= 250 || morphing || routeGustOn) {
      bucketFrames = 0; bucketTime = 0; slowBuckets = 0;
    }

    if (morphing) {
      const k = Math.min(1, Math.max(0, (now - morphStart) / morphDur));
      const e = k * k * k * (k * (k * 6 - 15) + 10);
      for (let i = 0; i < NP; i++) cur[i] = from[i] + (to[i] - from[i]) * e;
      for (let i = 0; i < NS; i++) sCur[i] = sFrom[i] + (sTo[i] - sFrom[i]) * e;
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

    // wind speed: tempo + energy while playing, a lazy breeze when paused, shaped by the page
    const tempoF = Math.min(1.8, Math.max(0.55, s.tempo / 110));
    let target = (s.isPlaying ? (0.55 + s.energy * 1.25) * tempoF : 0.2) * cur[P.speed];
    if (reduced) target *= 0.12;
    speed += (target - speed) * Math.min(1, dt * 1.6);
    const boost = speed + routeEnv * 2.2;
    travel += dt * boost * UNIT;
    scrapTravel += dt * boost * UNIT * cur[P.scrapSpeed];
    spinT += dt * (reduced ? 0.15 : 0.4 + speed * 0.8) * cur[P.spin];
    barTime += dt / 6;
    driftX += dt * boost * UNIT * 0.0025 * (0.6 + Math.abs(Math.cos(cur[P.angle])) * 0.4);
    driftY += dt * boost * UNIT * 0.0025 * (0.22 + Math.sin(cur[P.angle]) * 0.5);

    // beats: a pulse every beat, a gust of swirls every 4th beat
    if (s.isPlaying && !reduced && s.tempo > 0) {
      const beat = Math.floor((s.positionMs / 1000) * (s.tempo / 60));
      if (beat !== lastBeat) {
        const step = beat - lastBeat;
        if (lastBeat >= 0 && step > 0 && step <= 2) {
          pulse = 0.25 + s.energy * 0.35;
          if (beat % 4 === 0) {
            gust = 0.6 + s.energy * 0.6;
            gustPos = -1.6;
            if (!routeGustOn) sweepSeed = (sweepSeed + 1) % 997;
          }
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

    // gust strokes follow whichever front is stronger (route change beats a beat gust)
    const beatSweep = gust * 0.6;
    const routeLeads = routeEnv >= beatSweep;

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

    const fast = Math.min(1.6, speed) / 1.6; // 0 lazy .. 1 fast
    ribbonU.uTravel.value = travel;
    ribbonU.uLen.value = cur[P.len];
    ribbonU.uWidth.value = cur[P.width];
    ribbonU.uAlpha.value = cur[P.alpha] * q.alphaComp;
    ribbonU.uDensity.value = cur[P.density];
    ribbonU.uBars.value = cur[P.bars];
    ribbonU.uBarTime.value = barTime;
    ribbonU.uLayers.value = cur[P.layers];
    ribbonU.uTintK.value = cur[P.tint];
    ribbonU.uCurl.value = sCur[S.curl];
    // faster / more energetic music -> tighter curls; each beat squeezes them a little more
    ribbonU.uCurlR.value = sCur[S.curlR] * (1.12 - 0.3 * fast) * (1 - pulse * cur[P.beat] * 0.22);
    ribbonU.uTurnK.value = sCur[S.turnK] * (0.92 + 0.12 * fast);
    ribbonU.uWaveAmp.value = sCur[S.waveAmp];
    ribbonU.uWaveFreq.value = sCur[S.waveFreq];
    ribbonU.uBraid.value = sCur[S.braid];
    ribbonU.uLife.value = sCur[S.life];
    ribbonU.uSweep.value = reduced ? 0 : routeLeads ? routeEnv : beatSweep;
    ribbonU.uSweepPos.value = routeLeads ? routeFront : gustPos;
    ribbonU.uSweepSeed.value = sweepSeed;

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
    level = -1;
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
    ribbonBase.dispose();
    ribbonGeo.dispose();
    ribbonMat.dispose();
    flakeBase.dispose();
    flakeGeo.dispose();
    flakeMat.dispose();
    glyphTex.dispose();
    renderer.dispose();
  };
}
