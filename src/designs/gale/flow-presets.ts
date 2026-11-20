// Extra per-page parameters for the Gale · Flow swirl ribbons. The flow field itself (angle,
// crosswind, merging currents, vortex, bars, density, scraps, sky...) still comes from the
// straight Gale presets in scene-presets.ts; these only shape how each wind line is drawn.
import { presetFor } from './scene-presets';

/** Indices into a swirl vector (Float32Array, blended without allocating). */
export const S = {
  curl: 0, // 0..1 share of strokes that curl into loops (smoothly, per-stroke threshold)
  curlR: 1, // curl radius multiplier
  turnK: 2, // curl turn multiplier (turns are clamped to <= 1.75 in the shader)
  waveAmp: 3, // perpendicular wave amplitude multiplier
  waveFreq: 4, // waves per stroke multiplier
  braid: 5, // 0..1 lock the waves of the two currents in antiphase so they braid
  life: 6, // stroke life length (longer = slower draw / erase)
} as const;
export const NS = 7;

type Swirl = Partial<Record<keyof typeof S, number>>;

const BASE: Required<Swirl> = { curl: 0.85, curlR: 1, turnK: 1, waveAmp: 1, waveFreq: 1, braid: 0, life: 1 };

const SWIRLS: Record<string, Swirl> = {
  // lazy breezy swirls
  home: {},
  // crosswind swirls crossing each other: a bit quicker, more waves, smaller curls
  search: { curl: 0.75, curlR: 0.85, waveFreq: 1.25, life: 0.9 },
  // slow, long, soft gentle waves with rare curls
  library: { curl: 0.16, curlR: 1.25, turnK: 0.8, waveAmp: 0.7, waveFreq: 0.6, life: 1.7 },
  // rising steam: loose wobble, curling at the top
  stats: { curl: 0.95, curlR: 0.95, turnK: 1.1, waveAmp: 1.25, waveFreq: 0.8, life: 1.1 },
  // two currents braiding together
  similar: { curl: 0.5, waveAmp: 1.3, waveFreq: 1, braid: 1, life: 1.1 },
  // orbiting the cover, tight curls
  nowPlaying: { curl: 1, curlR: 0.8, turnK: 1.15, waveAmp: 0.9, waveFreq: 1.1 },
  // near-still: a few lazy curls drifting
  still: { curl: 0.8, curlR: 1.1, waveAmp: 0.8, waveFreq: 0.7, life: 1.3 },
};

const ROUTES: Record<string, string> = {
  home: '/', search: '/search', library: '/library', stats: '/stats', similar: '/similar',
  nowPlaying: '/now-playing', still: '/__still',
};

// keyed by the straight preset vector, so the route -> page mapping lives in one place
const BY_PRESET = new Map<Float32Array, Float32Array>();
for (const [name, sw] of Object.entries(SWIRLS)) {
  const v = new Float32Array(NS);
  const full = { ...BASE, ...sw };
  for (const k of Object.keys(S) as (keyof typeof S)[]) v[S[k]] = full[k];
  BY_PRESET.set(presetFor(ROUTES[name]), v);
}
const FALLBACK = BY_PRESET.get(presetFor('/__still')) as Float32Array;

/** The swirl vector for a route path (shared; never mutate it). */
export function swirlFor(route: string): Float32Array {
  return BY_PRESET.get(presetFor(route)) ?? FALLBACK;
}
