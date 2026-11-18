// Listening statistics computed from plays (Spotify export format + Drift plays). Pure functions.
import { localArt } from './localArt';
import { ytThumb } from './youtube/match';
import type { Play, TimeRange, Track } from '../types';

export type Trend = 'up' | 'down' | 'same' | 'new';

export interface RankedItem {
  key: string;
  name: string;
  sub?: string; // artist for tracks/albums
  trackId?: string;
  hue: number;
  /** Cover art (track/album art; artists use art from one of their songs). */
  art?: string;
  minutes: number;
  streams: number;
  rank: number;
  trend: Trend;
}

export interface StatsResult {
  totals: { minutes: number; streams: number; tracks: number; artists: number; albums: number };
  comparison: number | null; // % change in minutes vs previous equal period
  topTracks: RankedItem[];
  topArtists: RankedItem[];
  topAlbums: RankedItem[];
  genreMix: { genre: string; share: number; minutes: number }[];
  heatmap: number[][]; // [day 0=Mon..6=Sun][hour 0..23] minutes
  habits: {
    streamsPerDay: number;
    minutesPerDay: number;
    peakHour: number | null;
    busiestDay: number | null; // 0=Mon
    skipRate: number;
    streakDays: number;
  };
  hasData: boolean;
}

const DAY = 86400000;
const RANGE_DAYS: Record<TimeRange, number | null> = { '4w': 28, '6m': 182, all: null };

function hashHue(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.floor((((h >>> 0) * 0.6180339887) % 1) * 360);
}

interface Agg { name: string; sub?: string; trackId?: string; art?: string; ms: number; streams: number }

function artOf(t: Track | undefined): string | undefined {
  if (!t) return undefined;
  return t.artUrl ?? localArt.get(t.id) ?? (t.youtubeId ? ytThumb(t.youtubeId) : undefined);
}

function bump(m: Map<string, Agg>, key: string, init: () => Omit<Agg, 'ms' | 'streams'>, ms: number, counted: boolean, art?: string) {
  let e = m.get(key);
  if (!e) { e = { ...init(), ms: 0, streams: 0 }; m.set(key, e); }
  if (art && !e.art) e.art = art;
  e.ms += ms;
  if (counted) e.streams++;
}

function rankMap(m: Map<string, Agg>): Map<string, number> {
  const sorted = Array.from(m.entries()).sort((a, b) => b[1].ms - a[1].ms);
  const r = new Map<string, number>();
  sorted.forEach(([k], i) => r.set(k, i + 1));
  return r;
}

function topOf(m: Map<string, Agg>, prev: Map<string, Agg> | null, tracksById: Record<string, Track>, n = Infinity): RankedItem[] {
  const prevRank = prev ? rankMap(prev) : null;
  return Array.from(m.entries())
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, n)
    .map(([key, a], i) => {
      const rank = i + 1;
      let trend: Trend = 'same';
      if (prevRank) {
        const pr = prevRank.get(key);
        trend = pr == null ? 'new' : pr > rank ? 'up' : pr < rank ? 'down' : 'same';
      }
      const t = a.trackId ? tracksById[a.trackId] : undefined;
      return { key, name: a.name, sub: a.sub, trackId: a.trackId, hue: t?.hue ?? hashHue(key), art: a.art ?? artOf(t), minutes: Math.round(a.ms / 60000), streams: a.streams, rank, trend };
    });
}

export function computeStats(
  plays: Play[],
  range: TimeRange,
  opts: { countPlayAfterMs: number; now?: Date; tracks?: Record<string, Track> },
): StatsResult {
  const now = (opts.now ?? new Date()).getTime();
  const tracksById = opts.tracks ?? {};
  // title|artist → track for plays without trackId
  const byKey = new Map<string, Track>();
  for (const t of Object.values(tracksById)) byKey.set(`${t.title}|${t.artist}`.toLowerCase(), t);

  const days = RANGE_DAYS[range];
  const start = days == null ? -Infinity : now - days * DAY;
  const prevStart = days == null ? -Infinity : now - 2 * days * DAY;

  const tracks = new Map<string, Agg>(), artists = new Map<string, Agg>(), albums = new Map<string, Agg>();
  const pTracks = new Map<string, Agg>(), pArtists = new Map<string, Agg>(), pAlbums = new Map<string, Agg>();
  const genreMs = new Map<string, number>();
  const heatmap = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const hourMs = new Array<number>(24).fill(0);
  const dayMs = new Array<number>(7).fill(0);
  const activeDays = new Set<string>();
  let totalMs = 0, prevMs = 0, streams = 0, skipped = 0, all = 0;
  let firstTs = Infinity;

  for (const p of plays) {
    const title = p.master_metadata_track_name;
    if (!title) continue; // podcasts / unknown
    const tms = Date.parse(p.ts);
    if (Number.isNaN(tms) || tms > now) continue;
    const artist = p.master_metadata_album_artist_name ?? 'Unknown artist';
    const album = p.master_metadata_album_album_name ?? 'Unknown album';
    const ms = p.ms_played || 0;
    const counted = ms >= opts.countPlayAfterMs;
    const track = (p.trackId && tracksById[p.trackId]) || byKey.get(`${title}|${artist}`.toLowerCase());
    const tKey = track?.id ?? `${title}|${artist}`.toLowerCase();

    if (tms >= start) {
      all++;
      if (p.skipped) skipped++;
      totalMs += ms;
      if (counted) streams++;
      if (tms < firstTs) firstTs = tms;
      const art = artOf(track);
      bump(tracks, tKey, () => ({ name: title, sub: artist, trackId: track?.id }), ms, counted, art);
      bump(artists, artist.toLowerCase(), () => ({ name: artist }), ms, counted, art);
      bump(albums, `${album}|${artist}`.toLowerCase(), () => ({ name: album, sub: artist }), ms, counted, art);
      const gs = track?.genres;
      if (gs && gs.length) for (const g of gs) genreMs.set(g, (genreMs.get(g) ?? 0) + ms / gs.length);
      const d = new Date(tms);
      const dow = (d.getDay() + 6) % 7; // Monday = 0
      const h = d.getHours();
      heatmap[dow][h] += ms / 60000;
      hourMs[h] += ms;
      dayMs[dow] += ms;
      if (counted) activeDays.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    } else if (tms >= prevStart) {
      prevMs += ms;
      bump(pTracks, tKey, () => ({ name: title, sub: artist }), ms, counted);
      bump(pArtists, artist.toLowerCase(), () => ({ name: artist }), ms, counted);
      bump(pAlbums, `${album}|${artist}`.toLowerCase(), () => ({ name: album, sub: artist }), ms, counted);
    }
  }

  const hasPrev = days != null;
  const comparison = hasPrev && prevMs > 0 ? Math.round(((totalMs - prevMs) / prevMs) * 100) : null;

  // genre mix
  const gTotal = Array.from(genreMs.values()).reduce((a, b) => a + b, 0);
  const gSorted = Array.from(genreMs.entries()).sort((a, b) => b[1] - a[1]);
  const genreMix = gSorted.slice(0, 6).map(([genre, ms]) => ({ genre, minutes: Math.round(ms / 60000), share: gTotal ? ms / gTotal : 0 }));
  const otherMs = gSorted.slice(6).reduce((a, [, ms]) => a + ms, 0);
  if (otherMs > 0) genreMix.push({ genre: 'Other', minutes: Math.round(otherMs / 60000), share: otherMs / gTotal });

  // per-day averages over the range length (or since first play for lifetime)
  const spanDays = Math.max(1, days ?? (firstTs === Infinity ? 1 : Math.ceil((now - firstTs) / DAY)));

  // streak: consecutive days up to today (allow today to be empty if yesterday counted)
  let streak = 0;
  const cursor = new Date(now);
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (!activeDays.has(key(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (activeDays.has(key(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

  const argmax = (arr: number[]) => { let bi = -1, bv = 0; arr.forEach((v, i) => { if (v > bv) { bv = v; bi = i; } }); return bi === -1 ? null : bi; };

  return {
    totals: { minutes: Math.round(totalMs / 60000), streams, tracks: tracks.size, artists: artists.size, albums: albums.size },
    comparison,
    topTracks: topOf(tracks, hasPrev ? pTracks : null, tracksById),
    topArtists: topOf(artists, hasPrev ? pArtists : null, tracksById),
    topAlbums: topOf(albums, hasPrev ? pAlbums : null, tracksById),
    genreMix,
    heatmap,
    habits: {
      streamsPerDay: Math.round((streams / spanDays) * 10) / 10,
      minutesPerDay: Math.round(totalMs / 60000 / spanDays),
      peakHour: argmax(hourMs),
      busiestDay: argmax(dayMs),
      skipRate: all ? skipped / all : 0,
      streakDays: streak,
    },
    hasData: all > 0,
  };
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_NAMES_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function formatHour(h: number): string {
  const ampm = h < 12 ? 'am' : 'pm';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${ampm}`;
}
