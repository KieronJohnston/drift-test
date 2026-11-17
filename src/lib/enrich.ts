// Fills in what Spotify no longer provides, so Smart Flow and Stats have something to work with:
//  - Sound (tempo, energy, mood/valence, danceability) from ReccoBeats: free, no key, looked up by Spotify track id.
//    https://reccobeats.com  (third-party; may be slow or unavailable, so failures are reported, not fatal)
//  - Genres from Last.fm tags (needs a free API key in .env.local as VITE_LASTFM_API_KEY).
// Each song is looked up once; results are saved on the track. Only Spotify track ids and
// song/artist names are sent; nothing about the user.
import { useEffect, useState } from 'react';
import { useDrift } from '../store/useDrift';
import type { AudioFeatures, Track } from '../types';

export interface EnrichStatus {
  running: boolean;
  phase: 'idle' | 'sound' | 'genres' | 'done';
  soundDone: number;
  soundTotal: number;
  genresDone: number;
  genresTotal: number;
  soundError: string | null;
  genresError: string | null;
}

let status: EnrichStatus = { running: false, phase: 'idle', soundDone: 0, soundTotal: 0, genresDone: 0, genresTotal: 0, soundError: null, genresError: null };
const listeners = new Set<(s: EnrichStatus) => void>();
function update(patch: Partial<EnrichStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}
export function getEnrichStatus() { return status; }
export function useEnrichStatus(): EnrichStatus {
  const [s, setS] = useState(status);
  useEffect(() => { listeners.add(setS); return () => { listeners.delete(setS); }; }, []);
  return s;
}

const LASTFM_KEY = (import.meta.env.VITE_LASTFM_API_KEY as string | undefined)?.trim() ?? '';
export const hasLastfmKey = () => LASTFM_KEY.length > 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spotifyId = (t: Track) => t.spotifyUri?.startsWith('spotify:track:') ? t.spotifyUri.slice('spotify:track:'.length) : null;

/** How much of the library has sound data (for hints on Home / Similar). */
export function soundCoverage(tracks: Record<string, Track>): { withSound: number; total: number } {
  const list = Object.values(tracks);
  return { withSound: list.filter((t) => t.features?.energy != null).length, total: list.length };
}

/* ---------------- ReccoBeats ---------------- */

interface RBItem { id?: string; href?: string; tempo?: number; energy?: number; valence?: number; danceability?: number; loudness?: number }

async function rbFetch(ids: string[]): Promise<RBItem[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://api.reccobeats.com/v1/audio-features?ids=${ids.join(',')}`);
    if (res.status === 429) { await sleep(Number(res.headers.get('Retry-After') ?? '3') * 1000); continue; }
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`ReccoBeats answered ${res.status}`);
    const body = (await res.json()) as { content?: RBItem[] } | RBItem[];
    return Array.isArray(body) ? body : body.content ?? [];
  }
  throw new Error('ReccoBeats is busy right now');
}

function toFeatures(i: RBItem): AudioFeatures {
  return { tempo: i.tempo != null ? Math.round(i.tempo) : undefined, energy: i.energy, valence: i.valence, danceability: i.danceability, loudness: i.loudness };
}

async function soundFor(batch: Track[]): Promise<Map<string, AudioFeatures | null>> {
  const ids = batch.map(spotifyId).filter((x): x is string => !!x);
  const out = new Map<string, AudioFeatures | null>();
  const items = await rbFetch(ids);
  // Responses for several ids carry an href back to the Spotify track; map by that.
  const byHref = new Map<string, RBItem>();
  for (const it of items) {
    const m = it.href?.match(/track\/([A-Za-z0-9]{22})/);
    if (m) byHref.set(m[1], it);
  }
  if (byHref.size || ids.length === 1) {
    for (const t of batch) {
      const id = spotifyId(t)!;
      const it = byHref.get(id) ?? (ids.length === 1 ? items[0] : undefined);
      out.set(t.id, it ? toFeatures(it) : null);
    }
    return out;
  }
  // No hrefs: fall back to one request per song so results can't get mixed up.
  for (const t of batch) {
    const one = await rbFetch([spotifyId(t)!]);
    out.set(t.id, one[0] ? toFeatures(one[0]) : null);
    await sleep(150);
  }
  return out;
}

/* ---------------- Last.fm ---------------- */

const NOT_GENRES = new Set(['seen live', 'favorites', 'favourites', 'favorite', 'favourite', 'albums i own', 'male vocalists', 'female vocalists',
  'british', 'american', 'uk', 'usa', 'canadian', 'french', 'german', 'all', 'beautiful', 'love', 'awesome', 'cool', 'spotify', 'my music']);
const artistTagCache = new Map<string, string[]>();

async function lastfm(method: string, params: Record<string, string>): Promise<{ toptags?: { tag?: { name: string; count: number }[] }; error?: number; message?: string }> {
  const q = new URLSearchParams({ method, api_key: LASTFM_KEY, format: 'json', autocorrect: '1', ...params });
  const res = await fetch(`https://ws.audioscrobbler.com/2.0/?${q}`);
  if (res.status === 429) { await sleep(2000); return lastfm(method, params); }
  const body = await res.json();
  if (body.error === 10 || body.error === 26) throw new Error('Last.fm rejected the API key. Check VITE_LASTFM_API_KEY in .env.local.');
  return body;
}

function cleanTags(tags: { name: string; count: number }[] | undefined, artist: string): string[] {
  const a = artist.toLowerCase();
  return (tags ?? [])
    .filter((t) => t.count >= 15)
    .map((t) => t.name.toLowerCase().trim())
    .filter((n) => n && n !== a && !NOT_GENRES.has(n) && !/^\d{2,4}s?$/.test(n) && n.length <= 24)
    .slice(0, 3);
}

async function genresFor(t: Track): Promise<string[]> {
  const track = await lastfm('track.gettoptags', { artist: t.artist, track: t.title });
  const fromTrack = cleanTags(track.toptags?.tag, t.artist);
  if (fromTrack.length >= 2) return fromTrack;
  const key = t.artist.toLowerCase();
  if (!artistTagCache.has(key)) {
    const art = await lastfm('artist.gettoptags', { artist: t.artist });
    artistTagCache.set(key, cleanTags(art.toptags?.tag, t.artist));
  }
  return Array.from(new Set([...fromTrack, ...(artistTagCache.get(key) ?? [])])).slice(0, 3);
}

/* ---------------- runner ---------------- */

let runningPromise: Promise<void> | null = null;

/** Look up sound data and genres for songs that don't have them yet. Safe to call often. */
export function enrichLibrary(opts: { retryFailed?: boolean } = {}): Promise<void> {
  if (runningPromise) return runningPromise;
  runningPromise = (async () => {
    const store = useDrift.getState();
    const all = Object.values(store.tracks);

    // Sound
    // featuresV 2 = includes loudness; songs analysed before that get one more lookup.
    const needSound = all.filter((t) => spotifyId(t) && (t.featuresV ?? 0) < 2 && (t.features?.energy != null || opts.retryFailed || !t.featuresCheckedAt));
    update({ running: true, phase: 'sound', soundDone: 0, soundTotal: needSound.length, soundError: null, genresError: null });
    for (let i = 0; i < needSound.length; i += 40) {
      const batch = needSound.slice(i, i + 40);
      try {
        const res = await soundFor(batch);
        const now = new Date().toISOString();
        const cur = useDrift.getState().tracks;
        useDrift.getState().upsertTracks(batch.filter((t) => cur[t.id]).map((t) => {
          const f = res.get(t.id);
          return { ...cur[t.id], featuresCheckedAt: now, featuresV: f ? 2 : cur[t.id].featuresV, ...(f ? { features: { ...cur[t.id].features, ...f } } : {}) };
        }));
      } catch (e) {
        const msg = e instanceof TypeError
          ? "Couldn't reach ReccoBeats (blocked by the browser, an extension or the network)."
          : e instanceof Error ? e.message : String(e);
        update({ soundError: msg });
        break;
      }
      update({ soundDone: Math.min(needSound.length, i + batch.length) });
      await sleep(300);
    }

    // Genres
    if (hasLastfmKey()) {
      const tracksNow = Object.values(useDrift.getState().tracks);
      const needGenres = tracksNow.filter((t) => !(t.genres?.length) && (opts.retryFailed || !t.genresCheckedAt));
      update({ phase: 'genres', genresDone: 0, genresTotal: needGenres.length });
      const pending: Track[] = [];
      const flush = () => { if (pending.length) { useDrift.getState().upsertTracks(pending.splice(0)); } };
      for (let i = 0; i < needGenres.length; i++) {
        const t = needGenres[i];
        try {
          const genres = await genresFor(t);
          const cur = useDrift.getState().tracks[t.id];
          if (cur) pending.push({ ...cur, genresCheckedAt: new Date().toISOString(), ...(genres.length ? { genres } : {}) });
        } catch (e) {
          update({ genresError: e instanceof TypeError ? "Couldn't reach Last.fm (blocked by the browser, an extension or the network)." : e instanceof Error ? e.message : String(e) });
          break;
        }
        if (pending.length >= 20) flush();
        update({ genresDone: i + 1 });
        await sleep(250); // stay well under Last.fm's rate limit
      }
      flush();
    }
    update({ running: false, phase: 'done' });
  })().finally(() => { runningPromise = null; });
  return runningPromise;
}
