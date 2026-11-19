// Cirrus scene: a calm flight through layered high-altitude cloud sheets at twilight blue.
// - one fullscreen sky quad (gradient + soft moon glow)
// - a handful of fbm-noise cloud planes recycled along z so the camera seems to drift forward
// - wind-blown seeds (points) streaming sideways past the camera with depth
// Speed and turbulence follow tempo / energy; valence warms or cools the light; pausing slows to near-still.
import * as THREE from 'three';
import type { SceneSignals } from '../types';

const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);
float fbm4(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = ROT * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * vnoise(p); p = ROT * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
`;

const SKY_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uAspect;
uniform float uWarm;
uniform float uGlow;
uniform vec2 uSun;
uniform float uTime;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  vec3 top = vec3(0.027, 0.071, 0.110);      // #07121c
  vec3 mid = vec3(0.063, 0.157, 0.227);      // #10283a
  vec3 horizonCool = vec3(0.13, 0.30, 0.42);
  vec3 horizonWarm = vec3(0.17, 0.34, 0.40);
  vec3 horizon = mix(horizonCool, horizonWarm, uWarm);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.5, uv.y));
  col = mix(col, top, smoothstep(0.42, 1.0, uv.y));

  // faint high haze bands
  float haze = fbm3(vec2(uv.x * 2.2 + uTime * 0.004, uv.y * 7.0));
  col += vec3(0.04, 0.08, 0.10) * smoothstep(0.45, 0.8, haze) * (1.0 - uv.y);

  // soft moon / sun glow
  vec2 p = uv - uSun; p.x *= uAspect;
  float d = length(p);
  vec3 glowCool = vec3(0.80, 0.93, 1.00);
  vec3 glowWarm = vec3(0.93, 0.95, 0.88);
  vec3 g = mix(glowCool, glowWarm, uWarm);
  float glow = exp(-d * 2.6) * 0.20 + exp(-d * 9.0) * 0.28 + smoothstep(0.045, 0.036, d) * 0.55;
  col += g * glow * uGlow;

  // dither to avoid banding
  col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

const CLOUD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uTurb;
uniform vec2 uSeed;
uniform float uOpacity;
uniform float uWarm;
uniform float uCover;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float mask = smoothstep(0.5, 0.12, length(c * vec2(1.0, 1.9)));
  if (mask <= 0.001) discard;
  vec2 q = uv * vec2(3.4, 1.5) + uSeed;
  vec2 drift = vec2(uTime * 0.035, uTime * 0.006);
  float w = fbm3(q * 0.7 - drift * 0.6);
  float n = fbm4(q + drift + (w - 0.5) * (0.6 + uTurb));
  float base = n + mask * 0.55 - uCover;
  float dens = smoothstep(0.0, 0.42, base) * mask;
  if (dens <= 0.002) discard;
  // cheap self-shadow: sample toward the light (up-left)
  float n2 = fbm3(q + drift + vec2(-0.09, 0.12) + (w - 0.5) * (0.6 + uTurb));
  float light = clamp((n - n2) * 3.0 + 0.55, 0.0, 1.0);
  vec3 shadow = vec3(0.10, 0.22, 0.31);
  vec3 lit = mix(vec3(0.70, 0.84, 0.94), vec3(0.66, 0.84, 0.84), uWarm);
  vec3 col = mix(shadow, lit, light * 0.75 + dens * 0.25);
  gl_FragColor = vec4(col, dens * uOpacity);
}
`;

const SEED_VERT = /* glsl */ `
attribute vec3 aBase;
attribute float aRand;
uniform float uTravel;
uniform float uWind;
uniform float uTime;
uniform float uPixel;
varying float vAlpha;
void main() {
  vec3 box = vec3(44.0, 24.0, 46.0);
  vec3 p = aBase;
  p.x += uWind * (0.6 + aRand * 0.8);
  p.z += uTravel * (0.8 + aRand * 0.4);
  p.y += sin(uTime * 0.6 + aRand * 40.0) * 0.3;
  p = mod(p + box * 0.5, box) - box * 0.5;
  p.z -= 21.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = -mv.z;
  gl_PointSize = clamp(uPixel * (0.7 + aRand * 1.3) * (12.0 / max(depth, 0.5)), 0.0, 22.0 * uPixel);
  vAlpha = smoothstep(44.0, 26.0, depth) * smoothstep(0.6, 3.5, depth) * (0.35 + aRand * 0.65);
}
`;

const SEED_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(0.7, 2.4);
  float d = length(p);
  float a = smoothstep(0.5, 0.0, d);
  if (a <= 0.01) discard;
  gl_FragColor = vec4(vec3(0.86, 0.96, 1.0), a * vAlpha * 0.75);
}
`;

const FAR = -54;
const NEAR_RESET = -1;
const SPAN = NEAR_RESET - FAR;

interface Cloud {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseOpacity: number;
}

export function mountCirrusScene(canvas: HTMLCanvasElement, getSignals: () => SceneSignals): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x07121c, 1);
  const dpr = () => Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr());

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 120);
  camera.position.set(0, 0, 0);

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQuery.matches;

  // --- sky ---
  const skyGeo = new THREE.PlaneGeometry(2, 2);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthWrite: false, depthTest: false,
    uniforms: { uAspect: { value: 1 }, uWarm: { value: 0.5 }, uGlow: { value: 1 }, uSun: { value: new THREE.Vector2(0.78, 0.8) }, uTime: { value: 0 } },
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // --- clouds ---
  const cloudGeo = new THREE.PlaneGeometry(48, 18);
  const CLOUD_COUNT = 9;
  const clouds: Cloud[] = [];
  const placeCloud = (c: Cloud, z: number) => {
    const low = Math.random() < 0.62;
    c.mesh.position.set((Math.random() * 2 - 1) * 16, low ? -4 - Math.random() * 5 : 3 + Math.random() * 5, z);
    c.mesh.rotation.x = low ? -0.35 : 0.25;
    c.mesh.scale.setScalar(0.8 + Math.random() * 0.6);
    c.mat.uniforms.uSeed.value.set(Math.random() * 100, Math.random() * 100);
    c.mat.uniforms.uCover.value = 0.48 + Math.random() * 0.14;
    c.baseOpacity = low ? 0.5 + Math.random() * 0.18 : 0.32 + Math.random() * 0.16;
  };
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uTurb: { value: 0.5 }, uSeed: { value: new THREE.Vector2() }, uOpacity: { value: 0 }, uWarm: { value: 0.5 }, uCover: { value: 0.55 } },
    });
    const mesh = new THREE.Mesh(cloudGeo, mat);
    const c: Cloud = { mesh, mat, baseOpacity: 0.6 };
    placeCloud(c, FAR + (SPAN * i) / CLOUD_COUNT);
    scene.add(mesh);
    clouds.push(c);
  }

  // --- wind-blown seeds ---
  const SEED_COUNT = reduced ? 260 : 720;
  const seedGeo = new THREE.BufferGeometry();
  const base = new Float32Array(SEED_COUNT * 3);
  const rand = new Float32Array(SEED_COUNT);
  for (let i = 0; i < SEED_COUNT; i++) {
    base[i * 3] = (Math.random() - 0.5) * 44;
    base[i * 3 + 1] = (Math.random() - 0.5) * 24;
    base[i * 3 + 2] = (Math.random() - 0.5) * 46;
    rand[i] = Math.random();
  }
  seedGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SEED_COUNT * 3), 3));
  seedGeo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
  seedGeo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
  const seedMat = new THREE.ShaderMaterial({
    vertexShader: SEED_VERT, fragmentShader: SEED_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTravel: { value: 0 }, uWind: { value: 0 }, uTime: { value: 0 }, uPixel: { value: dpr() } },
  });
  const seeds = new THREE.Points(seedGeo, seedMat);
  seeds.frustumCulled = false;
  seeds.renderOrder = 5;
  scene.add(seeds);

  // --- sizing ---
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(dpr());
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    skyMat.uniforms.uAspect.value = camera.aspect;
    seedMat.uniforms.uPixel.value = dpr();
  };
  resize();
  window.addEventListener('resize', resize);
  const onMotion = () => { reduced = motionQuery.matches; };
  motionQuery.addEventListener('change', onMotion);

  // --- smoothed state ---
  const st = { speed: 1.2, turb: 0.5, warm: 0.5, glow: 1, sunX: 0.78, sunY: 0.8, camX: 0, camY: 0 };
  let cloudTime = Math.random() * 50;
  let travel = 0;
  let wind = 0;
  let clock = 0;
  let raf = 0;
  let last = performance.now();
  let running = false;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const s = getSignals();
    const motion = reduced ? 0.12 : 1;

    const tempoF = THREE.MathUtils.clamp((s.tempo - 60) / 120, 0, 1.4);
    const targetSpeed = s.isPlaying ? 0.7 + tempoF * 1.3 + s.energy * 1.4 : 0.1;
    const targetTurb = s.isPlaying ? 0.3 + s.energy * 1.0 : 0.25;
    const k = Math.min(1, dt * 0.9);
    st.speed += (targetSpeed - st.speed) * k;
    st.turb += (targetTurb - st.turb) * k;
    st.warm += (THREE.MathUtils.clamp(s.valence, 0, 1) - st.warm) * Math.min(1, dt * 0.5);
    const np = s.route.startsWith('/now-playing');
    const targetGlow = (np ? 1.35 : 1) * (s.isPlaying ? 1 : 0.8);
    st.glow += (targetGlow - st.glow) * Math.min(1, dt * 1.2);
    st.sunX += ((np ? 0.5 : 0.8) - st.sunX) * Math.min(1, dt * 0.8);
    st.sunY += ((np ? 0.82 : 0.8) - st.sunY) * Math.min(1, dt * 0.8);

    const speed = st.speed * motion;
    clock += dt * motion;
    cloudTime += dt * (0.25 + st.turb * 0.9) * (s.isPlaying ? 1 : 0.25) * motion;
    travel += speed * dt;
    wind += speed * 0.55 * dt;

    // gentle sway + pointer parallax
    const px = reduced ? 0 : s.pointerX;
    const py = reduced ? 0 : s.pointerY;
    const tx = Math.sin(clock * 0.07) * 1.1 + px * 1.3;
    const ty = Math.sin(clock * 0.05 + 1.3) * 0.4 + py * 0.7;
    const pk = Math.min(1, dt * 2);
    st.camX += (tx - st.camX) * pk;
    st.camY += (ty - st.camY) * pk;
    camera.position.set(st.camX, st.camY, 0);
    camera.lookAt(st.camX * 0.35, st.camY * 0.3 + 0.4, -30);
    camera.rotation.z = Math.sin(clock * 0.04) * 0.015 - px * 0.01;

    skyMat.uniforms.uWarm.value = st.warm;
    skyMat.uniforms.uGlow.value = st.glow;
    skyMat.uniforms.uTime.value = cloudTime;
    (skyMat.uniforms.uSun.value as THREE.Vector2).set(st.sunX, st.sunY);

    for (const c of clouds) {
      const m = c.mesh;
      m.position.z += speed * dt;
      m.position.x += speed * 0.18 * dt;
      if (m.position.z > NEAR_RESET) placeCloud(c, m.position.z - SPAN);
      const z = m.position.z;
      const fade = THREE.MathUtils.smoothstep(z, FAR, FAR + 12) * (1 - THREE.MathUtils.smoothstep(z, -9, NEAR_RESET));
      c.mat.uniforms.uOpacity.value = c.baseOpacity * fade;
      c.mat.uniforms.uTime.value = cloudTime;
      c.mat.uniforms.uTurb.value = st.turb;
      c.mat.uniforms.uWarm.value = st.warm;
    }

    seedMat.uniforms.uTravel.value = travel;
    seedMat.uniforms.uWind.value = wind;
    seedMat.uniforms.uTime.value = clock;

    renderer.render(scene, camera);
  };

  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  const onVisibility = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener('visibilitychange', onVisibility);
  if (!document.hidden) start();
  else renderer.render(scene, camera);

  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', resize);
    motionQuery.removeEventListener('change', onMotion);
    skyGeo.dispose();
    skyMat.dispose();
    cloudGeo.dispose();
    for (const c of clouds) c.mat.dispose();
    seedGeo.dispose();
    seedMat.dispose();
    scene.clear();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
