// Library search: case- and accent-insensitive, prefix and whole-word matches rank higher.
import type { Play, Playlist, Track } from '../types';

export function normalise(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** 0 = no match. Higher is better. */
export function matchScore(text: string, query: string): number {
  const t = normalise(text);
  const q = normalise(query);
  if (!q) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  const words = t.split(/[\s\-_.,:()]+/);
  if (words.some((w) => w.startsWith(q))) return 60;
  if (t.includes(q)) return 40;
  // all query words present somewhere
  const qw = q.split(/\s+/).filter(Boolean);
  if (qw.length > 1 && qw.every((w) => t.includes(w))) return 30;
  // loose subsequence match (typo-tolerant-ish)
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length && q.length >= 3 ? 10 : 0;
}

export interface NamedGroup { name: string; tracks: Track[]; score: number; hue: number }
export interface SearchResults {
  songs: { track: Track; score: number }[];
  artists: NamedGroup[];
  albums: (NamedGroup & { artist: string })[];
  playlists: { playlist: Playlist; score: number }[];
  local: Track[];
  top: { kind: 'song'; track: Track } | { kind: 'artist'; group: NamedGroup } | { kind: 'album'; group: NamedGroup & { artist: string } } | { kind: 'playlist'; playlist: Playlist } | null;
}

export function searchLibrary(query: string, tracks: Track[], playlists: Playlist[]): SearchResults {
  const songs = tracks
    .map((track) => ({
      track,
      score: Math.max(matchScore(track.title, query), matchScore(track.artist, query) * 0.7, matchScore(track.album, query) * 0.6),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);

  const byArtist = new Map<string, Track[]>();
  const byAlbum = new Map<string, Track[]>();
  for (const t of tracks) {
    byArtist.set(t.artist, [...(byArtist.get(t.artist) ?? []), t]);
    byAlbum.set(`${t.album}\u0000${t.artist}`, [...(byAlbum.get(`${t.album}\u0000${t.artist}`) ?? []), t]);
  }
  const artists = Array.from(byArtist.entries())
    .map(([name, ts]) => ({ name, tracks: ts, score: matchScore(name, query), hue: ts[0].hue }))
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score);
  const albums = Array.from(byAlbum.entries())
    .map(([key, ts]) => {
      const [name, artist] = key.split('\u0000');
      return { name, artist, tracks: ts, score: Math.max(matchScore(name, query), matchScore(artist, query) * 0.5), hue: ts[0].hue };
    })
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score);
  const pls = playlists
    .map((playlist) => ({ playlist, score: matchScore(playlist.name, query) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score);
  const local = songs.filter((s) => s.track.sources.includes('local')).map((s) => s.track);

  const candidates: { score: number; top: SearchResults['top'] }[] = [];
  if (songs[0]) candidates.push({ score: songs[0].score, top: { kind: 'song', track: songs[0].track } });
  if (artists[0]) candidates.push({ score: artists[0].score + 1, top: { kind: 'artist', group: artists[0] } });
  if (albums[0]) candidates.push({ score: albums[0].score - 1, top: { kind: 'album', group: albums[0] } });
  if (pls[0]) candidates.push({ score: pls[0].score, top: { kind: 'playlist', playlist: pls[0].playlist } });
  candidates.sort((a, b) => b.score - a.score);

  return { songs, artists, albums, playlists: pls, local, top: candidates[0]?.top ?? null };
}

const RECENT_KEY = 'drift-recent-searches';
export function getRecentSearches(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]; } catch { return []; }
}
export function saveRecentSearches(list: string[]) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* storage unavailable */ }
}
export function pushRecentSearch(q: string): string[] {
  const v = q.trim();
  if (!v) return getRecentSearches();
  const list = [v, ...getRecentSearches().filter((x) => normalise(x) !== normalise(v))].slice(0, 8);
  saveRecentSearches(list);
  return list;
}

export interface Mood { name: string; note: string; hue: number; target?: { energy?: number; valence?: number; tempo?: number; danceability?: number } }
export const MOODS: Mood[] = [
  { name: 'Focus', note: 'Steady, low energy', hue: 200, target: { energy: 0.35, valence: 0.5, tempo: 95 } },
  { name: 'Chill', note: 'Slow and easy', hue: 180, target: { energy: 0.25, valence: 0.55, tempo: 85 } },
  { name: 'Upbeat', note: 'Bright and quick', hue: 45, target: { energy: 0.75, valence: 0.8, tempo: 125 } },
  { name: 'Late night', note: 'Dark and mellow', hue: 260, target: { energy: 0.35, valence: 0.2, tempo: 90 } },
  { name: 'Workout', note: 'High energy, fast', hue: 10, target: { energy: 0.95, valence: 0.6, tempo: 140 } },
  { name: 'Throwback', note: 'Songs you used to play', hue: 30 },
  { name: 'Feel good', note: 'Happy, mid tempo', hue: 330, target: { energy: 0.6, valence: 0.9, tempo: 110 } },
  { name: 'Wake up', note: 'Gentle, bright start', hue: 50, target: { energy: 0.5, valence: 0.7, tempo: 105 } },
  { name: 'Fresh start', note: 'Optimistic and light', hue: 95, target: { energy: 0.6, valence: 0.8, tempo: 112 } },
  { name: 'Coffee', note: 'Warm and easy', hue: 25, target: { energy: 0.4, valence: 0.65, tempo: 98 } },
  { name: 'Commute', note: 'Keeps you moving', hue: 215, target: { energy: 0.65, valence: 0.6, tempo: 115 } },
  { name: 'Acoustic', note: 'Soft, unplugged feel', hue: 35, target: { energy: 0.3, valence: 0.55, tempo: 95, danceability: 0.4 } },
  { name: 'Deep focus', note: 'Quiet, minimal, steady', hue: 225, target: { energy: 0.2, valence: 0.4, tempo: 80 } },
  { name: 'Sunshine', note: 'Warm and bright', hue: 55, target: { energy: 0.7, valence: 0.9, tempo: 118 } },
  { name: 'Unwind', note: 'Wind down after the day', hue: 165, target: { energy: 0.3, valence: 0.6, tempo: 88 } },
  { name: 'Dinner', note: 'Smooth background', hue: 15, target: { energy: 0.35, valence: 0.65, tempo: 100, danceability: 0.5 } },
  { name: 'Party', note: 'Loud and danceable', hue: 300, target: { energy: 0.85, valence: 0.8, tempo: 124, danceability: 0.85 } },
  { name: 'Romance', note: 'Slow and tender', hue: 345, target: { energy: 0.35, valence: 0.6, tempo: 85 } },
  { name: 'Night drive', note: 'Moody, steady pulse', hue: 245, target: { energy: 0.55, valence: 0.3, tempo: 105 } },
  { name: 'Lo-fi', note: 'Laid-back beats', hue: 285, target: { energy: 0.3, valence: 0.45, tempo: 82, danceability: 0.6 } },
  { name: 'Rain', note: 'Grey-sky calm', hue: 205, target: { energy: 0.2, valence: 0.3, tempo: 75 } },
  { name: 'Melancholy', note: 'Sad and reflective', hue: 235, target: { energy: 0.3, valence: 0.12, tempo: 85 } },
  { name: 'Ambient', note: 'Atmospheric, barely there', hue: 190, target: { energy: 0.12, valence: 0.35, tempo: 70 } },
  { name: 'Sleep', note: 'Very calm and slow', hue: 270, target: { energy: 0.1, valence: 0.3, tempo: 65 } },
  { name: 'Surprise me', note: 'Anything goes', hue: 120 },
];

/* ---------- Moods by time of day (Home's Smart Flow section) ---------- */

export type DaySlot = 'morning' | 'afternoon' | 'evening' | 'night';
/** Local-time slots: Morning 5–11, Afternoon 12–16, Evening 17–21, Late night 22–4. */
export const DAY_SLOTS: { slot: DaySlot; start: number; label: string; moods: string[] }[] = [
  { slot: 'morning', start: 5, label: 'for this morning', moods: ['Wake up', 'Fresh start', 'Focus', 'Commute', 'Coffee', 'Upbeat', 'Acoustic', 'Workout'] },
  { slot: 'afternoon', start: 12, label: 'for this afternoon', moods: ['Focus', 'Deep focus', 'Feel good', 'Upbeat', 'Sunshine', 'Throwback', 'Workout', 'Surprise me'] },
  { slot: 'evening', start: 17, label: 'for this evening', moods: ['Unwind', 'Chill', 'Dinner', 'Feel good', 'Party', 'Romance', 'Throwback', 'Acoustic'] },
  { slot: 'night', start: 22, label: 'for late night', moods: ['Chill', 'Night drive', 'Sleep', 'Lo-fi', 'Rain', 'Melancholy', 'Deep focus', 'Ambient'] },
];

export function daySlotFor(d: Date = new Date()): (typeof DAY_SLOTS)[number] {
  const h = d.getHours();
  let cur = DAY_SLOTS[DAY_SLOTS.length - 1]; // before 5am is still late night
  for (const s of DAY_SLOTS) if (h >= s.start) cur = s;
  return cur;
}

/** Milliseconds until the next slot boundary (5:00, 12:00, 17:00 or 22:00 local time). */
export function msUntilNextSlot(d: Date = new Date()): number {
  const next = DAY_SLOTS.map((s) => {
    const t = new Date(d); t.setHours(s.start, 0, 0, 0);
    if (t.getTime() <= d.getTime()) t.setDate(t.getDate() + 1);
    return t.getTime();
  }).sort((a, b) => a - b)[0];
  return Math.max(1000, next - d.getTime());
}

export function moodsForSlot(slot: (typeof DAY_SLOTS)[number]): Mood[] {
  return slot.moods.map((n) => MOODS.find((m) => m.name === n)).filter((m): m is Mood => !!m);
}

/** Songs a mood should start from: Throwback prefers songs not played for 90+ days; others use everything. */
export function moodPool(mood: Mood, tracks: Track[], plays: Play[]): Track[] {
  if (mood.name !== 'Throwback') return tracks;
  const now = Date.now();
  const last = new Map<string, number>();
  for (const p of plays) if (p.trackId) last.set(p.trackId, Math.max(last.get(p.trackId) ?? 0, Date.parse(p.ts)));
  const old = tracks.filter((t) => { const l = last.get(t.id); return l != null && now - l > 90 * 86400000; });
  return old.length ? old : tracks;
}

/** Pick a starting track for a mood by closeness of audio features. */
export function pickMoodSeed(mood: Mood, tracks: Track[]): Track | null {
  if (!tracks.length) return null;
  if (!mood.target) return tracks[Math.floor(Math.random() * tracks.length)];
  const tg = mood.target;
  const scored = tracks.map((t) => {
    const f = t.features ?? {};
    let d = 0, n = 0;
    if (tg.energy != null && f.energy != null) { d += Math.abs(tg.energy - f.energy); n++; }
    if (tg.valence != null && f.valence != null) { d += Math.abs(tg.valence - f.valence); n++; }
    if (tg.tempo != null && f.tempo != null) { d += Math.min(1, Math.abs(tg.tempo - f.tempo) / 60); n++; }
    if (tg.danceability != null && f.danceability != null) { d += Math.abs(tg.danceability - f.danceability); n++; }
    return { t, d: n ? d / n : 1 };
  }).sort((a, b) => a.d - b.d);
  const top = scored.slice(0, 5);
  return top[Math.floor(Math.random() * top.length)].t;
}

/* ---------- Search page "before you type" helpers ---------- */


/** Artists the user plays most, by number of plays. */
export function topArtistsFromPlays(plays: Play[], limit = 8): { name: string; plays: number }[] {
  const counts = new Map<string, number>();
  for (const p of plays) {
    const a = p.master_metadata_album_artist_name;
    if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, n]) => ({ name, plays: n }));
}

/** Genres weighted by how often the user plays songs tagged with them. */
export function topGenresFromPlays(plays: Play[], tracks: Record<string, Track>, limit = 12): string[] {
  const byName = new Map<string, Track>();
  for (const t of Object.values(tracks)) byName.set(`${t.title}|${t.artist}`.toLowerCase(), t);
  const counts = new Map<string, number>();
  for (const p of plays) {
    const t = (p.trackId && tracks[p.trackId]) || byName.get(`${p.master_metadata_track_name}|${p.master_metadata_album_artist_name}`.toLowerCase());
    for (const g of t?.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([g]) => g);
}
