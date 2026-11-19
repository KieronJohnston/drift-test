// Vortex scene: a GPU particle whirlwind + spiralling ribbon streams that react to the music,
// with the album art floating at the eye of the storm on /now-playing.
import * as THREE from 'three';
import type { SceneSignals } from '../types';

const PARTICLES = 30000;
const RIBBONS = 5;
const RIBBON_SEGS = 220;
const H = 9; // vortex height in world units

// ---------- shaders ----------
const BG_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }`;
const BG_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform vec2 uGlow;      // glow centre in uv
uniform float uPulse;
uniform float uAspect;
void main() {
  vec3 top = vec3(0.043, 0.118, 0.173);   // #0b1e2c
  vec3 bot = vec3(0.024, 0.059, 0.094);   // #060f18
  vec3 col = mix(bot, top, smoothstep(0.0, 1.0, vUv.y));
  vec2 d = vUv - uGlow; d.x *= uAspect;
  float g = exp(-dot(d, d) * 3.2);
  col += vec3(0.10, 0.28, 0.33) * g * (0.55 + 0.25 * uPulse);
  // faint horizontal scanlines for the HUD feel
  col *= 0.97 + 0.03 * sin(gl_FragCoord.y * 1.6);
  // vignette
  vec2 v = vUv - 0.5; col *= 1.0 - dot(v, v) * 0.9;
  gl_FragColor = vec4(col, 1.0);
}`;

const COMMON = /* glsl */`
uniform float uSpin;     // accumulated rotation (radians)
uniform float uRise;     // accumulated rise
uniform float uTime;
uniform float uSpread;   // energy-driven
uniform float uTurb;     // turbulence
uniform float uPulse;    // 0..1 beat pulse
float radiusAt(float h) { // h 0..1 bottom..top: funnel shape
  return 0.35 + pow(h, 1.6) * 3.1;
}`;

const P_VERT = /* glsl */`
${COMMON}
attribute vec4 aSeed;   // x: radial jitter, y: height, z: angle, w: random
uniform float uPixel;
uniform float uSize;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float h = fract(aSeed.y + uRise * (0.4 + aSeed.w * 0.6));
  float r = radiusAt(h) * (0.55 + aSeed.x * 0.9) * uSpread;
  r *= 1.0 + uPulse * 0.14 * (0.5 + aSeed.w);
  // inner particles orbit faster (differential rotation)
  float ang = aSeed.z + uSpin * (1.4 / (0.45 + r * 0.55)) * (0.8 + aSeed.w * 0.4);
  float t = uTime * (0.6 + aSeed.w);
  vec3 p = vec3(cos(ang) * r, (h - 0.5) * ${H.toFixed(1)}, sin(ang) * r);
  // turbulence: wobbling offsets, stronger with energy
  p.x += sin(t * 1.3 + aSeed.z * 7.0) * uTurb * 0.25 * (0.3 + h);
  p.z += cos(t * 1.1 + aSeed.y * 9.0) * uTurb * 0.25 * (0.3 + h);
  p.y += sin(t * 0.9 + aSeed.x * 11.0) * uTurb * 0.18;
  // the funnel axis snakes a little
  p.x += sin(h * 3.0 + uTime * 0.35) * 0.35 * h;
  p.z += cos(h * 2.5 + uTime * 0.3) * 0.25 * h;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = uSize * (0.5 + aSeed.w * 1.1) * (1.0 + uPulse * 0.6);
  gl_PointSize = size * uPixel * (10.0 / -mv.z);
  // fade at the top and bottom of the funnel
  vAlpha = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.82, 1.0, h)) * (0.35 + 0.65 * aSeed.x);
  vec3 sky = vec3(0.769, 0.925, 1.0);   // #c4ecff
  vec3 teal = vec3(0.435, 0.827, 0.863); // #6fd3dc
  vColor = mix(teal, sky, aSeed.x);
  if (aSeed.w > 0.93) vColor = vec3(1.0);
  if (aSeed.w > 0.996) vColor = vec3(1.0, 0.78, 0.55); // the one tiny warm highlight
}`;
const P_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  a *= a;
  gl_FragColor = vec4(vColor * a * vAlpha * uOpacity * 0.6, 1.0);
}`;

const R_VERT = /* glsl */`
${COMMON}
attribute float aU;     // 0..1 along ribbon
attribute float aSide;  // -1 / 1
uniform float uOffset;
uniform float uTurns;
uniform float uWidth;
uniform float uSpeed;
varying float vU;
varying float vSide;
void main() {
  float u = aU;
  float h = u;
  float r = (radiusAt(h) * 0.9 + 0.25) * uSpread * (1.0 + uPulse * 0.08);
  float ang = uOffset + u * uTurns * 6.2831853 + uSpin * uSpeed;
  vec3 p = vec3(cos(ang) * r, (h - 0.5) * ${H.toFixed(1)} * 1.02, sin(ang) * r);
  p.x += sin(h * 3.0 + uTime * 0.35) * 0.35 * h;
  p.z += cos(h * 2.5 + uTime * 0.3) * 0.25 * h;
  p.y += sin(u * 18.0 + uTime * 1.5 + uOffset) * 0.06 * uTurb;
  // ribbon width runs along the vertical axis, tilted with the spiral
  p.y += aSide * uWidth * (0.4 + h);
  p += vec3(cos(ang), 0.0, sin(ang)) * aSide * uWidth * 0.4;
  vU = u; vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const R_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
uniform float uTime;
uniform float uOffset;
uniform vec3 uColor;
varying float vU;
varying float vSide;
void main() {
  float ends = smoothstep(0.0, 0.18, vU) * (1.0 - smoothstep(0.7, 1.0, vU));
  float edge = 1.0 - abs(vSide);
  float core = pow(edge, 3.0) * 0.9 + edge * 0.25;
  // light travelling up the ribbon
  float streak = 0.6 + 0.4 * sin(vU * 40.0 - uTime * 3.0 + uOffset * 5.0);
  float a = ends * core * streak * uOpacity;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

const C_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const C_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uHue;
uniform float uOpacity;
uniform float uPulse;
vec3 hsl2rgb(float h, float s, float l) {
  vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
}
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = vUv - 0.5;
  // angular "HUD" frame: chamfered corners
  float d = box(p, vec2(0.5), 0.0);
  float cham = (abs(p.x) + abs(p.y)) - 0.92;   // cut the corners
  float shape = max(d, cham);
  if (shape > 0.0) discard;
  vec3 grad = mix(hsl2rgb(uHue / 360.0, 0.45, 0.22), hsl2rgb(fract(uHue / 360.0 + 0.08), 0.55, 0.55), vUv.y);
  vec3 col = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : grad;
  // 1px-ish luminous border
  float rim = smoothstep(-0.012, 0.0, shape);
  col = mix(col, vec3(0.769, 0.925, 1.0), rim * (0.8 + uPulse * 0.2));
  // a subtle sheen sweeping across
  col += vec3(0.05, 0.09, 0.1) * smoothstep(0.0, 0.5, vUv.y - vUv.x + 0.2) * (1.0 - smoothstep(0.5, 1.0, vUv.y - vUv.x + 0.2));
  gl_FragColor = vec4(col, uOpacity);
}`;

// ---------- framing per route ----------
interface Frame { nx: number; ny: number; scale: number; tiltX: number; tiltZ: number; spread: number; opacity: number; }
function frameFor(route: string): Frame {
  if (route === '/now-playing') return { nx: 0, ny: 0, scale: 0.78, tiltX: 0.08, tiltZ: 0, spread: 1.15, opacity: 1 };
  if (route === '/stats') return { nx: 0, ny: -0.95, scale: 1.25, tiltX: 0.95, tiltZ: 0.05, spread: 1.7, opacity: 0.7 };
  if (route === '/') return { nx: 0.5, ny: -0.05, scale: 0.95, tiltX: 0.1, tiltZ: -0.22, spread: 1, opacity: 1 };
  return { nx: 0.62, ny: 0, scale: 0.85, tiltX: 0.12, tiltZ: -0.3, spread: 0.95, opacity: 0.6 };
}

const COVER_SEL = '.drift-nowplaying > div:nth-child(2) > div:first-child > div:first-child';

export function mountVortex(canvas: HTMLCanvasElement, getSignals: () => SceneSignals): () => void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch (e) {
    console.warn('Vortex: WebGL unavailable', e);
    return () => {};
  }
  renderer.setClearColor(0x060f18, 1);
  // Lets design.css hide the DOM cover on /now-playing only when the 3D cover can replace it.
  document.documentElement.dataset.vortexGl = '1';
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  const CAM_Z = 14;
  camera.position.set(0, 0, CAM_Z);

  // background gradient quad
  const bgGeo = new THREE.PlaneGeometry(2, 2);
  const bgMat = new THREE.ShaderMaterial({
    vertexShader: BG_VERT, fragmentShader: BG_FRAG, depthWrite: false, depthTest: false,
    uniforms: { uGlow: { value: new THREE.Vector2(0.7, 0.5) }, uPulse: { value: 0 }, uAspect: { value: 1 } },
  });
  const bg = new THREE.Mesh(bgGeo, bgMat);
  bg.frustumCulled = false; bg.renderOrder = -10;
  scene.add(bg);

  const rig = new THREE.Group();   // position + scale per route
  const tilt = new THREE.Group();  // tilt per route
  rig.add(tilt); scene.add(rig);

  const shared = {
    uSpin: { value: 0 }, uRise: { value: 0 }, uTime: { value: 0 },
    uSpread: { value: 1 }, uTurb: { value: 0.5 }, uPulse: { value: 0 },
  };

  // particles
  const pGeo = new THREE.BufferGeometry();
  const seeds = new Float32Array(PARTICLES * 4);
  for (let i = 0; i < PARTICLES; i++) {
    const jitter = Math.pow(Math.random(), 0.7);
    seeds[i * 4] = jitter;
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random() * Math.PI * 2;
    seeds[i * 4 + 3] = Math.random();
  }
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  const pMat = new THREE.ShaderMaterial({
    vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uPixel: { value: 1 }, uSize: { value: 3.0 }, uOpacity: { value: 1 } },
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  tilt.add(points);

  // ribbons
  const rGeo = new THREE.BufferGeometry();
  const aU = new Float32Array((RIBBON_SEGS + 1) * 2);
  const aSide = new Float32Array((RIBBON_SEGS + 1) * 2);
  const idx: number[] = [];
  for (let i = 0; i <= RIBBON_SEGS; i++) {
    aU[i * 2] = aU[i * 2 + 1] = i / RIBBON_SEGS;
    aSide[i * 2] = -1; aSide[i * 2 + 1] = 1;
    if (i < RIBBON_SEGS) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  rGeo.setAttribute('aU', new THREE.BufferAttribute(aU, 1));
  rGeo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
  rGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RIBBON_SEGS + 1) * 2 * 3), 3));
  rGeo.setIndex(idx);
  const ribbonMats: THREE.ShaderMaterial[] = [];
  const ribbonColors = [0xc4ecff, 0x6fd3dc, 0xffffff, 0x6fd3dc, 0xc4ecff];
  for (let i = 0; i < RIBBONS; i++) {
    const m = new THREE.ShaderMaterial({
      vertexShader: R_VERT, fragmentShader: R_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: {
        ...shared,
        uOffset: { value: (i / RIBBONS) * Math.PI * 2 },
        uTurns: { value: 1.6 + i * 0.25 },
        uWidth: { value: 0.07 + (i % 2) * 0.05 },
        uSpeed: { value: 0.55 + i * 0.07 },
        uOpacity: { value: 0.32 },
        uColor: { value: new THREE.Color(ribbonColors[i]) },
      },
    });
    ribbonMats.push(m);
    const mesh = new THREE.Mesh(rGeo, m);
    mesh.frustumCulled = false;
    tilt.add(mesh);
  }

  // HUD rings at the base of the funnel
  const ringGeos: THREE.BufferGeometry[] = [];
  const ringMat = new THREE.LineBasicMaterial({ color: 0x6fd3dc, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringMat2 = new THREE.LineDashedMaterial({ color: 0xc4ecff, transparent: true, opacity: 0.25, dashSize: 0.18, gapSize: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const rings: THREE.Line[] = [];
  [1.2, 2.1, 3.4].forEach((r, i) => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 128; k++) { const a = (k / 128) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)); }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    ringGeos.push(g);
    const line = new THREE.Line(g, i === 1 ? ringMat2 : ringMat);
    if (i === 1) line.computeLineDistances();
    line.position.y = -H / 2 + 0.2 + i * 0.15;
    rings.push(line); tilt.add(line);
  });

  // album-art plane
  const coverGeo = new THREE.PlaneGeometry(1, 1);
  const coverMat = new THREE.ShaderMaterial({
    vertexShader: C_VERT, fragmentShader: C_FRAG, transparent: true, depthWrite: false,
    uniforms: { uMap: { value: null as THREE.Texture | null }, uHasMap: { value: 0 }, uHue: { value: 205 }, uOpacity: { value: 0 }, uPulse: { value: 0 } },
  });
  const cover = new THREE.Mesh(coverGeo, coverMat);
  cover.renderOrder = -1; // drawn first so particles in front of it still show
  scene.add(cover);
  // glow halo behind the cover
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: C_VERT,
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uOpacity;
      void main(){ float d = length(vUv-0.5); float a = exp(-d*d*14.0) * uOpacity; gl_FragColor = vec4(vec3(0.44,0.83,0.86)*a*0.6, 1.0); }`,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.renderOrder = -2;
  scene.add(halo);

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  let texUrl: string | null = null;
  let texture: THREE.Texture | null = null;
  let disposed = false;
  const setCover = (url: string | null) => {
    if (url === texUrl) return;
    texUrl = url;
    coverMat.uniforms.uHasMap.value = 0;
    if (texture) { texture.dispose(); texture = null; }
    if (!url) return;
    loader.load(url, (tex) => {
      if (disposed || texUrl !== url) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      texture = tex;
      coverMat.uniforms.uMap.value = tex;
      coverMat.uniforms.uHasMap.value = 1;
    }, undefined, () => { /* CORS or network failure: keep the hue gradient */ });
  };

  // ---------- sizing ----------
  let W = 1, Hh = 1;
  const resize = () => {
    W = window.innerWidth; Hh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, Hh, false);
    camera.aspect = W / Hh;
    camera.updateProjectionMatrix();
    pMat.uniforms.uPixel.value = dpr * Math.min(1.4, Math.max(0.7, Hh / 900));
    bgMat.uniforms.uAspect.value = W / Hh;
  };
  resize();
  window.addEventListener('resize', resize);

  const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * CAM_Z;

  // eased state
  const cur = { ...frameFor(getSignals().route), wx: 0, wy: 0 };
  let speed = 0.4, spread = 1, turb = 0.4, pulse = 0, coverOp = 0, coverSize = 4, coverX = 0, coverY = 0;
  let firstFrame = true;
  const clock = new THREE.Clock();
  let raf = 0;
  let running = false;

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    const s = getSignals();
    const calm = reduced.matches;
    const k = (rate: number) => 1 - Math.exp(-dt * rate);

    // music → motion targets
    const energy = THREE.MathUtils.clamp(s.energy, 0, 1);
    const tempo = THREE.MathUtils.clamp(s.tempo || 110, 50, 200);
    const tSpeed = s.isPlaying ? 0.25 + (tempo / 120) * 0.7 : 0.08;
    const tSpread = s.isPlaying ? 0.85 + energy * 0.45 : 0.82;
    const tTurb = s.isPlaying ? 0.3 + energy * 1.3 : 0.2;
    speed += (tSpeed * (calm ? 0.15 : 1) - speed) * k(1.5);
    turb += (tTurb * (calm ? 0.2 : 1) - turb) * k(1.5);
    let beat = 0;
    if (s.isPlaying && !calm) {
      const phase = (s.positionMs * tempo) / 60000;
      beat = Math.pow(1 - (phase - Math.floor(phase)), 5) * (0.45 + energy * 0.55);
    }
    pulse += (beat - pulse) * k(beat > pulse ? 30 : 8);

    // route framing
    const f = frameFor(s.route);
    const halfW = halfH * camera.aspect;
    let tx = f.nx * halfW, ty = f.ny * halfH, tScale = f.scale;
    const onNP = s.route === '/now-playing';
    let tCover = 0;
    if (onNP && s.trackId) {
      const el = document.querySelector<HTMLElement>(COVER_SEL);
      const r = el?.getBoundingClientRect();
      if (r && r.width > 10) {
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        tx = ((cx / W) * 2 - 1) * halfW;
        ty = -((cy / Hh) * 2 - 1) * halfH;
        const size = (r.width / Hh) * halfH * 2;
        coverSize += (size - coverSize) * (firstFrame ? 1 : k(6));
        tScale = Math.max(0.55, Math.min(1.0, size / 5.2));
      } else {
        coverSize += (Math.min(halfH, halfW) * 0.9 - coverSize) * k(6);
      }
      tCover = 1;
    }
    const kf = firstFrame ? 1 : k(2.2);
    cur.wx += (tx - cur.wx) * kf; cur.wy += (ty - cur.wy) * kf;
    cur.scale += (tScale - cur.scale) * kf;
    cur.tiltX += (f.tiltX - cur.tiltX) * kf; cur.tiltZ += (f.tiltZ - cur.tiltZ) * kf;
    cur.spread += (f.spread - cur.spread) * kf; cur.opacity += (f.opacity - cur.opacity) * kf;
    spread += (tSpread * cur.spread - spread) * k(2);
    coverX += (cur.wx - coverX) * (firstFrame ? 1 : k(8));
    coverY += (cur.wy - coverY) * (firstFrame ? 1 : k(8));
    coverOp += (tCover - coverOp) * k(3);
    firstFrame = false;

    rig.position.set(cur.wx, cur.wy, 0);
    rig.scale.setScalar(cur.scale);
    tilt.rotation.set(cur.tiltX + s.pointerY * 0.06, 0, cur.tiltZ + s.pointerX * -0.04);

    // integrate
    shared.uSpin.value += dt * speed;
    shared.uRise.value += dt * (0.015 + speed * 0.03);
    shared.uTime.value += dt * (calm ? 0.2 : 1);
    shared.uSpread.value = spread;
    shared.uTurb.value = turb;
    shared.uPulse.value = pulse;
    pMat.uniforms.uOpacity.value = cur.opacity * (s.isPlaying ? 1 : 0.8);
    for (const m of ribbonMats) m.uniforms.uOpacity.value = 0.3 * cur.opacity * (0.75 + pulse * 0.5);
    rings.forEach((r, i) => { r.rotation.y += dt * speed * (i % 2 ? -0.4 : 0.6); });
    ringMat.opacity = 0.3 * cur.opacity + pulse * 0.25;

    // cover
    setCover(onNP ? s.coverUrl : texUrl);
    coverMat.uniforms.uHue.value = s.hue;
    coverMat.uniforms.uOpacity.value = coverOp;
    coverMat.uniforms.uPulse.value = pulse;
    haloMat.uniforms.uOpacity.value = coverOp * (0.7 + pulse * 0.5);
    cover.visible = halo.visible = coverOp > 0.01;
    coverMat.depthWrite = coverOp > 0.9;
    const t = shared.uTime.value;
    const bob = calm ? 0 : Math.sin(t * 0.9) * 0.08 * coverSize / 4;
    cover.position.set(coverX, coverY + bob, 0.5);
    cover.scale.setScalar(coverSize * (1 + pulse * 0.012));
    cover.rotation.set(-s.pointerY * 0.22 + (calm ? 0 : Math.sin(t * 0.6) * 0.03), s.pointerX * 0.28 + (calm ? 0 : Math.cos(t * 0.5) * 0.04), 0);
    halo.position.set(coverX, coverY, -0.2);
    halo.scale.setScalar(coverSize * 2.3);

    // camera parallax
    camera.position.x += (s.pointerX * 0.35 - camera.position.x) * k(3);
    camera.position.y += (s.pointerY * 0.25 - camera.position.y) * k(3);
    camera.lookAt(camera.position.x * 0.5, camera.position.y * 0.5, 0);

    // background glow follows the vortex
    const gx = 0.5 + cur.wx / (halfW * 2), gy = 0.5 + cur.wy / (halfH * 2);
    bgMat.uniforms.uGlow.value.set(gx, gy);
    bgMat.uniforms.uPulse.value = pulse;

    renderer.render(scene, camera);
  };

  const start = () => { if (!running && !document.hidden) { running = true; clock.getDelta(); raf = requestAnimationFrame(frame); } };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  const onVis = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener('visibilitychange', onVis);
  start();

  return () => {
    disposed = true;
    delete document.documentElement.dataset.vortexGl;
    stop();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('resize', resize);
    texture?.dispose();
    [bgGeo, pGeo, rGeo, coverGeo, haloGeo, ...ringGeos].forEach((g) => g.dispose());
    [bgMat, pMat, coverMat, haloMat, ringMat, ringMat2, ...ribbonMats].forEach((m) => m.dispose());
    renderer.dispose();
  };
}
