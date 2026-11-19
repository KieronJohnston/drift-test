// Per-page wind presets for the Gale scene. Each page is a point in one parameter space;
// a route change interpolates every value from wherever the scene currently is to the new
// page's preset, so pages morph into each other instead of cutting.

/** Indices into a preset vector (a plain Float32Array so blending never allocates). */
export const P = {
  speed: 0, // wind speed multiplier (on top of tempo / energy)
  angle: 1, // base flow direction, radians CCW from +x
  cross: 2, // extra angle for the second current (crosswind)
  split: 3, // approach slope of two merging currents
  converge: 4, // squeeze the currents together past the centre
  vortex: 5, // 0 straight flow .. 1 spiral around the cover
  turns: 6, // spiral turns
  bars: 7, // stats: rising "bars" of brighter wind
  layers: 8, // library: quantise depth into parallax layers
  len: 9, // streak length multiplier
  width: 10, // streak width multiplier (softness)
  alpha: 11, // streak contrast
  density: 12, // fraction of streaks visible
  tint: 13, // how white the streak heads get
  beat: 14, // beat-pulse reactivity
  scrapAmt: 15, // paper scraps / leaves opacity
  scrapScale: 16, // paper scrap size
  scrapSpeed: 17, // scrap drift speed relative to the wind
  flutter: 18, // scrap flutter amplitude
  spin: 19, // scrap tumble rate
  glyphAmt: 20, // letter flakes opacity
  band: 21, // sky light-band strength
  bandAngle: 22, // sky light-band angle
  glow: 23, // glow behind the now-playing cover
  cloud: 24, // cloud brightness
} as const;
export const NP = 25;

type Preset = Partial<Record<keyof typeof P, number>>;

const BASE: Required<Preset> = {
  speed: 1, angle: 0.24, cross: 0, split: 0, converge: 0, vortex: 0, turns: 1.4, bars: 0, layers: 0,
  len: 1, width: 1, alpha: 1, density: 1, tint: 1, beat: 1,
  scrapAmt: 1, scrapScale: 1, scrapSpeed: 0.7, flutter: 1, spin: 1, glyphAmt: 0,
  band: 1, bandAngle: 0.22, glow: 0, cloud: 1,
};

const PRESETS: Record<string, Preset> = {
  // side breeze: streaks up-right, leaves & paper tumbling across
  home: {},
  // crosswind: steeper main current crossed by a flatter one, small paper + letter flakes
  search: {
    speed: 1.1, angle: 0.62, cross: -0.95, len: 0.85, density: 0.85,
    scrapAmt: 0.85, scrapScale: 0.5, scrapSpeed: 0.6, flutter: 1.3, spin: 1.2, glyphAmt: 1,
    band: 0.8, bandAngle: 0.55,
  },
  // calm layered drift: slow, long, soft, low contrast
  library: {
    speed: 0.4, angle: 0.12, layers: 1, len: 2.4, width: 2.2, alpha: 0.55, density: 0.75, tint: 0.4, beat: 0.4,
    scrapAmt: 0.35, scrapSpeed: 0.5, flutter: 0.6, spin: 0.4, band: 0.7, bandAngle: 0.12, cloud: 1.2,
  },
  // wind rising like a graph, with brighter stepped bars
  stats: {
    speed: 0.85, angle: 1.48, bars: 1, len: 1.1, density: 0.9,
    scrapAmt: 0.45, scrapScale: 0.7, scrapSpeed: 0.6, spin: 0.8, band: 0.9, bandAngle: 1.35,
  },
  // two currents from different angles merging toward the centre
  similar: {
    speed: 0.9, angle: 0.1, split: 0.55, converge: 1, len: 1.1, alpha: 0.85, scrapAmt: 0.6, band: 0.9, bandAngle: 0.1,
  },
  // a gale spiralling around the cover, beat-reactive
  nowPlaying: {
    speed: 1.3, vortex: 1, turns: 1.4, len: 1.25, width: 1.1, alpha: 1.15, density: 0.6, tint: 1.1, beat: 1.8,
    scrapAmt: 0.8, scrapSpeed: 0.8, spin: 1.4, glow: 1, band: 0.35, bandAngle: 0.6, cloud: 0.9,
  },
  // still air: very slow, sparse, scraps nearly hovering
  still: {
    speed: 0.22, angle: 0.18, len: 0.9, alpha: 0.7, density: 0.35, tint: 0.6, beat: 0.5,
    scrapAmt: 0.7, scrapSpeed: 0.25, flutter: 0.45, spin: 0.25, band: 0.8, bandAngle: 0.2,
  },
};

const VECTORS: Record<string, Float32Array> = {};
for (const [name, preset] of Object.entries(PRESETS)) {
  const v = new Float32Array(NP);
  const full = { ...BASE, ...preset };
  for (const k of Object.keys(P) as (keyof typeof P)[]) v[P[k]] = full[k];
  VECTORS[name] = v;
}

const under = (route: string, base: string) => route === base || route.startsWith(base + '/');

/** The preset vector for a route path (shared; never mutate it). */
export function presetFor(route: string): Float32Array {
  if (route === '/' || route === '') return VECTORS.home;
  if (under(route, '/search')) return VECTORS.search;
  if (under(route, '/library')) return VECTORS.library;
  if (under(route, '/stats')) return VECTORS.stats;
  if (under(route, '/similar')) return VECTORS.similar;
  if (under(route, '/now-playing')) return VECTORS.nowPlaying;
  return VECTORS.still;
}
