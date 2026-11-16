// Lyrics, via LRCLIB (https://lrclib.net): a free, community-contributed lyrics database with
// line-synced lyrics where available. LRCLIB is NOT a licensed lyrics provider, so this is for
// personal / small-tester use only. If Drift goes public, swap this provider for a licensed one
// (e.g. Musixmatch's paid API behind a small server). Lyrics are kept in memory for this session
// only and are never stored or shared.
import { useEffect, useState } from 'react';
import type { Track } from '../types';

export interface LyricLine { timeMs: number; text: string }

export interface Lyrics {
  synced: LyricLine[] | null;
  plain: string | null;
  instrumental: boolean;
  /** Shown under the lyrics. */
  attribution: string;
}

export type LyricsStatus = 'idle' | 'loading' | 'found' | 'none' | 'error';

const ATTRIBUTION = 'Lyrics from LRCLIB (community)';
const cache = new Map<string, Lyrics | null>();
const inflight = new Map<string, Promise<Lyrics | null>>();

/** Parse LRC text ("[mm:ss.xx] line") into timed lines. */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
      out.push({ timeMs: Number(m[1]) * 60000 + Number(m[2]) * 1000 + frac, text });
    }
  }
  return out.sort((a, b) => a.timeMs - b.timeMs);
}

/** Index of the line being sung at `positionMs` (-1 before the first line). */
export function currentLineIndex(lines: LyricLine[], positionMs: number): number {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= positionMs + 150) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function toLyrics(r: LrclibRecord): Lyrics | null {
  const synced = r.syncedLyrics ? parseLrc(r.syncedLyrics) : null;
  const plain = r.plainLyrics?.trim() || null;
  if (!r.instrumental && !synced?.length && !plain) return null;
  return { synced: synced?.length ? synced : null, plain, instrumental: !!r.instrumental, attribution: ATTRIBUTION };
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s*[([].*?[)\]]\s*/g, ' ').trim();

async function fetchFromLrclib(t: Track): Promise<Lyrics | null> {
  const durationSec = Math.round(t.durationMs / 1000);
  // 1) exact lookup (title, artist, album, duration within ~2s)
  const exact = new URLSearchParams({ track_name: t.title, artist_name: t.artist, album_name: t.album, duration: String(durationSec) });
  const r1 = await fetch(`https://lrclib.net/api/get?${exact}`);
  if (r1.ok) {
    const found = toLyrics(await r1.json() as LrclibRecord);
    if (found) return found;
  } else if (r1.status !== 404) {
    throw new Error(`LRCLIB ${r1.status}`);
  }
  // 2) search fallback: best match by title/artist, closest duration, prefer synced
  const r2 = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: t.title, artist_name: t.artist })}`);
  if (!r2.ok) return null;
  const list = (await r2.json()) as LrclibRecord[];
  const title = norm(t.title), artist = norm(t.artist);
  const scored = list
    .filter((x) => x.trackName && norm(x.trackName) === title && x.artistName && norm(x.artistName).includes(artist.split(',')[0]))
    .map((x) => ({ x, score: (x.syncedLyrics ? 2 : 0) - Math.abs((x.duration ?? durationSec) - durationSec) / 10 }))
    .filter(({ x }) => Math.abs((x.duration ?? durationSec) - durationSec) <= 15)
    .sort((a, b) => b.score - a.score);
  return scored.length ? toLyrics(scored[0].x) : null;
}

export function getLyrics(t: Track): Promise<Lyrics | null> {
  if (cache.has(t.id)) return Promise.resolve(cache.get(t.id) ?? null);
  let p = inflight.get(t.id);
  if (!p) {
    p = fetchFromLrclib(t)
      .then((l) => { cache.set(t.id, l); return l; })
      .finally(() => inflight.delete(t.id));
    inflight.set(t.id, p);
  }
  return p;
}

/** React hook: lyrics for a track, fetched once per session. */
export function useLyrics(t: Track | null): { status: LyricsStatus; lyrics: Lyrics | null; retry: () => void } {
  const [state, setState] = useState<{ id: string | null; status: LyricsStatus; lyrics: Lyrics | null }>({ id: null, status: 'idle', lyrics: null });
  const [attempt, setAttempt] = useState(0);
  const id = t?.id ?? null;
  useEffect(() => {
    if (!t) return;
    let alive = true;
    const cached = cache.get(t.id);
    if (cache.has(t.id)) { setState({ id: t.id, status: cached ? 'found' : 'none', lyrics: cached ?? null }); return; }
    setState({ id: t.id, status: 'loading', lyrics: null });
    getLyrics(t)
      .then((l) => { if (alive) setState({ id: t.id, status: l ? 'found' : 'none', lyrics: l }); })
      .catch(() => { if (alive) setState({ id: t.id, status: 'error', lyrics: null }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]);
  if (!t) return { status: 'idle', lyrics: null, retry: () => {} };
  const current = state.id === t.id ? state : { status: 'loading' as LyricsStatus, lyrics: null };
  return { status: current.status, lyrics: current.lyrics, retry: () => { cache.delete(t.id); setAttempt((a) => a + 1); } };
}
