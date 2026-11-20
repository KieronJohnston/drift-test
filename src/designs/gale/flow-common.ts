// Shared one-off resources for the Gale · Flow scene, copied verbatim from scene.ts (which
// keeps them private) so the straight Gale scene stays untouched: baked cloud noise, the
// letter-flake glyph atlas and the paper-scrap / leaf / letter instance buffers.
import * as THREE from 'three';

export const MAX_FLAKES = 60;

function hash3(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Tileable 4-octave value-noise fbm in R, G, B (different seeds), normalised to 0..1. */
export function bakeNoise(size: number): THREE.DataTexture {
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
export function makeGlyphAtlas(): THREE.Texture {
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

export function buildFlakes(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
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
