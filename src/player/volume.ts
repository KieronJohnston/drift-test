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
