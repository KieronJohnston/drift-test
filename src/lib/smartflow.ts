// Smart Flow: picks what plays next based on the current song.
// Baseline scoring (no external services needed). Signals, each 0..1:
//  - sound: tempo / energy / mood closeness (when features are known)
//  - genre: shared genre tags
//  - artist: same artist (small boost, capped so the flow doesn't get stuck on one artist)
//  - steer: closeness to songs the user recently added to playlists (when settings.playlistsSteer)
//  - habit: how much the user plays it (from plays), with a skip penalty
// Mode weights trade closeness against discovery.
import type { FlowMode, Play, Playlist, QueueItem, Track } from '../types';

export interface FlowContext {
  tracks: Record<string, Track>;
  plays: Play[];
  playlists: Playlist[];
  mode: FlowMode;
  playlistsSteer: boolean;
  hideExplicit: boolean;
  allowYoutubeOnly: boolean;
  /** Track ids to avoid (recently played / already queued). */
  exclude: Set<string>;
  /** Optional mood; biases picks once a song is playing. */
  mood?: string | null;
  /** How strongly the mood counts (0.12 = gentle nudge from the welcome screen, higher for a mood tile). */
  moodWeight?: number;
}

/** Target features per welcome-screen mood (energy, valence, tempo). */
export const MOOD_TARGETS: Record<string, { energy?: number; valence?: number; tempo?: number }> = {
  Focus: { energy: 0.35, valence: 0.5, tempo: 95 },
  Chill: { energy: 0.25, valence: 0.55, tempo: 85 },
  Upbeat: { energy: 0.75, valence: 0.8, tempo: 120 },
  'Late night': { energy: 0.35, valence: 0.3, tempo: 90 },
  Workout: { energy: 0.9, valence: 0.6, tempo: 135 },
  'High energy': { energy: 0.88, valence: 0.6, tempo: 130 },
  'Feel good': { energy: 0.6, valence: 0.9, tempo: 110 },
  'Wake up': { energy: 0.55, valence: 0.75, tempo: 112 },
  'Fresh start': { energy: 0.6, valence: 0.8, tempo: 115 },
  Coffee: { energy: 0.4, valence: 0.65, tempo: 100 },
  Commute: { energy: 0.65, valence: 0.6, tempo: 118 },
  Acoustic: { energy: 0.3, valence: 0.55, tempo: 95 },
  'Deep focus': { energy: 0.25, valence: 0.4, tempo: 88 },
  Sunshine: { energy: 0.7, valence: 0.92, tempo: 116 },
  Unwind: { energy: 0.3, valence: 0.6, tempo: 90 },
  Dinner: { energy: 0.35, valence: 0.65, tempo: 95 },
  Party: { energy: 0.88, valence: 0.8, tempo: 124 },
  Romance: { energy: 0.4, valence: 0.6, tempo: 92 },
  'Night drive': { energy: 0.6, valence: 0.4, tempo: 108 },
  'Lo-fi': { energy: 0.3, valence: 0.5, tempo: 82 },
  Rain: { energy: 0.25, valence: 0.35, tempo: 85 },
  Melancholy: { energy: 0.3, valence: 0.18, tempo: 85 },
  Ambient: { energy: 0.15, valence: 0.45, tempo: 75 },
  Sleep: { energy: 0.1, valence: 0.4, tempo: 70 },
};

/** Pick a starting song for a mood: one of the best-fitting songs that has sound data, avoiding `exclude`. */
export function pickMoodSeed(mood: string, tracks: Track[], exclude: Set<string>): Track | null {
  const scored = tracks
    .filter((t) => t.features?.energy != null && !exclude.has(t.id))
    .map((t) => ({ t, fit: moodFit(t, mood) }))
    .sort((a, b) => b.fit - a.fit)
    .slice(0, 8);
  return scored.length ? scored[Math.floor(Math.random() * scored.length)].t : null;
}

export function moodFit(t: Track, mood: string | null | undefined): number {
  const target = mood ? MOOD_TARGETS[mood] : undefined;
  const f = t.features;
  if (!target || !f) return 0;
  const parts: number[] = [];
  if (target.energy != null && f.energy != null) parts.push(1 - Math.abs(target.energy - f.energy));
  if (target.valence != null && f.valence != null) parts.push(1 - Math.abs(target.valence - f.valence));
  if (target.tempo != null && f.tempo != null) parts.push(1 - clamp01(Math.abs(target.tempo - f.tempo) / 50));
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
}

export interface Scored {
  track: Track;
  score: number;
  reason: string;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function soundSimilarity(a: Track, b: Track): number | null {
  const fa = a.features, fb = b.features;
  if (!fa || !fb) return null;
  const parts: number[] = [];
  if (fa.tempo != null && fb.tempo != null) {
    // treat half/double time as close
    const t = Math.min(Math.abs(fa.tempo - fb.tempo), Math.abs(fa.tempo - fb.tempo * 2), Math.abs(fa.tempo * 2 - fb.tempo));
    parts.push(1 - clamp01(t / 40));
  }
  if (fa.energy != null && fb.energy != null) parts.push(1 - Math.abs(fa.energy - fb.energy));
  if (fa.valence != null && fb.valence != null) parts.push(1 - Math.abs(fa.valence - fb.valence));
  if (fa.danceability != null && fb.danceability != null) parts.push(1 - Math.abs(fa.danceability - fb.danceability));
  return parts.length ? parts.reduce((x, y) => x + y, 0) / parts.length : null;
}

function genreSimilarity(a: Track, b: Track): number {
  const ga = new Set(a.genres ?? []), gb = b.genres ?? [];
  if (!ga.size || !gb.length) return 0;
  const shared = gb.filter((g) => ga.has(g)).length;
  return shared / Math.max(ga.size, gb.length);
}

function habitScores(plays: Play[]): Map<string, { plays: number; skips: number }> {
  const m = new Map<string, { plays: number; skips: number }>();
  for (const p of plays) {
    const key = p.trackId ?? `${p.master_metadata_track_name}|${p.master_metadata_album_artist_name}`;
    const e = m.get(key) ?? { plays: 0, skips: 0 };
    e.plays++;
    if (p.skipped) e.skips++;
    m.set(key, e);
  }
  return m;
}

const MODE_WEIGHTS: Record<FlowMode, { sound: number; genre: number; artist: number; steer: number; habit: number; novelty: number }> = {
  close: { sound: 0.4, genre: 0.25, artist: 0.15, steer: 0.1, habit: 0.1, novelty: 0 },
  balanced: { sound: 0.35, genre: 0.2, artist: 0.08, steer: 0.17, habit: 0.1, novelty: 0.1 },
  explore: { sound: 0.3, genre: 0.12, artist: 0.03, steer: 0.15, habit: 0.0, novelty: 0.4 },
};

/** Rank every candidate track by how well it follows `seed`. */
export function getSimilar(seed: Track, ctx: FlowContext, limit = 20): Scored[] {
  const w = MODE_WEIGHTS[ctx.mode];
  const habits = habitScores(ctx.plays);
  const maxPlays = Math.max(1, ...Array.from(habits.values()).map((h) => h.plays));
  // Recently added playlist songs steer the flow.
  const steerIds = ctx.playlistsSteer
    ? Array.from(new Set(ctx.playlists.flatMap((p) => p.trackIds.slice(-10))))
    : [];
  const steerTracks = steerIds.map((id) => ctx.tracks[id]).filter(Boolean);

  const out: Scored[] = [];
  for (const t of Object.values(ctx.tracks)) {
    if (t.id === seed.id || ctx.exclude.has(t.id)) continue;
    if (ctx.hideExplicit && t.explicit) continue;
    if (!ctx.allowYoutubeOnly && t.sources.length === 1 && t.sources[0] === 'youtube') continue;

    const sound = soundSimilarity(seed, t);
    const genre = genreSimilarity(seed, t);
    const artist = seed.artist === t.artist ? 1 : 0;
    let steer = 0;
    if (steerTracks.length) {
      steer = Math.max(...steerTracks.map((s) => (soundSimilarity(s, t) ?? 0) * 0.6 + genreSimilarity(s, t) * 0.4));
    }
    const h = habits.get(t.id) ?? habits.get(`${t.title}|${t.artist}`);
    const habit = h ? clamp01(h.plays / maxPlays) * (1 - clamp01(h.skips / Math.max(1, h.plays))) : 0;
    const novelty = h ? 0 : 1;

    const soundPart = sound ?? genre; // fall back to genre when features unknown
    const mood = moodFit(t, ctx.mood);
    const mw = ctx.moodWeight ?? 0.12;
    const score = w.sound * soundPart + w.genre * genre + w.artist * artist + w.steer * steer + w.habit * habit + w.novelty * novelty + mw * mood;

    // Explain the strongest signal.
    const signals: [string, number][] = [
      ['similar tempo and energy', w.sound * soundPart],
      ['same genre', w.genre * genre],
      ['same artist', w.artist * artist],
      ['like songs you added', w.steer * steer],
      ['you play this a lot', w.habit * habit],
      ['new for you', w.novelty * novelty * 0.8],
      [`fits your ${(ctx.mood ?? '').toLowerCase()} mood`, mw * mood],
    ];
    signals.sort((a, b) => b[1] - a[1]);
    out.push({ track: t, score, reason: signals[0][0] });
  }
  out.sort((a, b) => b.score - a.score);
  // Diversity: no more than 2 tracks from the same artist in the top results.
  const perArtist = new Map<string, number>();
  const diverse: Scored[] = [];
  for (const s of out) {
    const n = perArtist.get(s.track.artist) ?? 0;
    if (n >= 2) continue;
    perArtist.set(s.track.artist, n + 1);
    diverse.push(s);
    if (diverse.length >= limit) break;
  }
  return diverse;
}

/** Build the Smart Flow part of Up next (after any playlist songs). */
export function buildFlow(seed: Track, ctx: FlowContext, count = 8): QueueItem[] {
  const picks: QueueItem[] = [];
  let current = seed;
  const exclude = new Set(ctx.exclude);
  for (let i = 0; i < count; i++) {
    const next = getSimilar(current, { ...ctx, exclude }, 5);
    if (!next.length) break;
    // Small randomness among the top 3 so flows don't repeat exactly.
    const choice = next[Math.floor(Math.random() * Math.min(3, next.length))];
    picks.push({ trackId: choice.track.id, reason: `Smart Flow: ${choice.reason}`, from: 'flow' });
    exclude.add(choice.track.id);
    current = choice.track;
  }
  return picks;
}
