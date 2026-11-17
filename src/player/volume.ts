// Maps the volume slider (0..1) to an output gain that sounds even across the whole slider.
// Ears hear loudness on a log scale, so a linear slider makes the top half sound almost the same
// and the bottom never gets quiet. This uses a 40 dB range: 100% = 0 dB, 50% = -20 dB, 10% = -36 dB,
// with a short linear ramp below 10% so 0 is true silence.
const RANGE_DB = 40;

export function perceptualGain(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  if (x === 0) return 0;
  const g = Math.pow(10, ((x - 1) * RANGE_DB) / 20);
  return x < 0.1 ? g * (x / 0.1) : g;
}

// ---- Normalise volume ----
// Evens out songs that were mastered louder or quieter. With a song's measured loudness (dB, from
// song analysis) we move it towards a target level; without it we only apply the chosen level offset.
export type NormaliseLevel = 'quiet' | 'normal' | 'loud';
const TARGET_DB: Record<NormaliseLevel, number> = { quiet: -20, normal: -14, loud: -9 };
const OFFSET_DB: Record<NormaliseLevel, number> = { quiet: -6, normal: 0, loud: 4 };

export function normaliseGain(level: NormaliseLevel, loudnessDb: number | undefined): number {
  const db = loudnessDb != null && Number.isFinite(loudnessDb)
    ? Math.max(-12, Math.min(6, TARGET_DB[level] - loudnessDb))
    : OFFSET_DB[level];
  return Math.pow(10, db / 20);
}
