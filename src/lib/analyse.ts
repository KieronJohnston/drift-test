// Estimate tempo (BPM) and energy (0..1) for local files, in the browser.
// Rough by design: good enough for Smart Flow to group similar-feeling songs.
//  - energy: RMS loudness of the first ~60 s, mapped to 0..1
//  - tempo: onset-strength envelope (positive energy changes) + autocorrelation over 70–180 BPM
import type { AudioFeatures } from '../types';

const ANALYSE_SECONDS = 60;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r));

let ctx: AudioContext | null = null;
function getCtx(): AudioContext {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  return ctx;
}

function mono(buf: AudioBuffer, maxSamples: number): Float32Array {
  const n = Math.min(buf.length, maxSamples);
  const out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

function estimateEnergy(x: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  const rms = Math.sqrt(sum / Math.max(1, x.length));
  // Typical mastered music RMS ~0.05 (quiet) .. ~0.3 (loud). Map to 0..1.
  return Math.max(0, Math.min(1, (rms - 0.04) / 0.26));
}

function estimateTempo(x: Float32Array, sampleRate: number): number | undefined {
  const hop = 512;
  const frames = Math.floor(x.length / hop);
  if (frames < 64) return undefined;
  // frame energies
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    const o = f * hop;
    for (let i = 0; i < hop; i++) s += x[o + i] * x[o + i];
    env[f] = Math.sqrt(s / hop);
  }
  // onset strength = positive first difference, mean-removed
  const onset = new Float32Array(frames);
  let mean = 0;
  for (let f = 1; f < frames; f++) { onset[f] = Math.max(0, env[f] - env[f - 1]); mean += onset[f]; }
  mean /= frames;
  for (let f = 0; f < frames; f++) onset[f] -= mean;

  const fps = sampleRate / hop;
  const minLag = Math.floor((60 / 180) * fps);
  const maxLag = Math.ceil((60 / 70) * fps);
  let bestLag = 0, best = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let f = lag; f < frames; f++) s += onset[f] * onset[f - lag];
    // slight preference for tempos near 120 to avoid half/double confusions
    const bpm = (60 * fps) / lag;
    const weight = 1 - Math.min(0.25, Math.abs(Math.log2(bpm / 120)) * 0.25);
    s *= weight;
    if (s > best) { best = s; bestLag = lag; }
  }
  if (!bestLag || best <= 0) return undefined;
  return Math.round((60 * fps) / bestLag);
}

/** Analyse one file. Returns {} if the browser can't decode it. */
export async function analyseFile(file: File): Promise<AudioFeatures> {
  try {
    // Only decode the start of large files to keep memory reasonable.
    const slice = file.size > 25_000_000 ? file.slice(0, 25_000_000) : file;
    const data = await slice.arrayBuffer();
    const buf = await getCtx().decodeAudioData(data);
    const x = mono(buf, Math.floor(buf.sampleRate * ANALYSE_SECONDS));
    return { energy: Math.round(estimateEnergy(x) * 100) / 100, tempo: estimateTempo(x, buf.sampleRate) };
  } catch {
    return {};
  }
}

export interface AnalyseJob { trackId: string; file: File }

/** Analyse files one at a time, yielding between files so the UI stays responsive. */
export async function analyseAll(
  jobs: AnalyseJob[],
  onProgress: (index: number, state: 'analysing' | 'done' | 'failed', features?: AudioFeatures) => void,
): Promise<Record<string, AudioFeatures>> {
  const out: Record<string, AudioFeatures> = {};
  for (let i = 0; i < jobs.length; i++) {
    onProgress(i, 'analysing');
    await yieldToUi();
    const f = await analyseFile(jobs[i].file);
    if (f.energy == null && f.tempo == null) onProgress(i, 'failed');
    else { out[jobs[i].trackId] = f; onProgress(i, 'done', f); }
    await yieldToUi();
  }
  return out;
}
