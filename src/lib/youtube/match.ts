// Find a YouTube video for a Drift track.
// With VITE_YOUTUBE_API_KEY set (in .env.local) we search the YouTube Data API v3. Each search costs
// ~100 quota units of the default 10,000/day, so every result (including "no match") is cached in
// localStorage and we never search the same track twice. Without a key, users can paste a link.
import type { Track } from '../../types';

const CACHE_KEY = 'drift-yt-matches';
const NO_MATCH = '__none__';

interface CacheEntry { id: string; manual?: boolean; at: number }
type Cache = Record<string, CacheEntry>;

function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Cache;
  } catch {
    return {};
  }
}

function writeCache(c: Cache) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* storage full or blocked */ }
}

function apiKey(): string | undefined {
  const k = import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined;
  return k && k.trim() ? k.trim() : undefined;
}

export function hasApiKey(): boolean {
  return !!apiKey();
}

/** undefined = never looked up; null = looked up, nothing found; string = video id. */
export function getCachedVideoId(trackId: string): string | null | undefined {
  const e = readCache()[trackId];
  if (!e) return undefined;
  return e.id === NO_MATCH ? null : e.id;
}

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Accepts a bare id or youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, music.youtube.com links. */
export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (ID_RE.test(s)) return s;
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return ID_RE.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = u.searchParams.get('v');
      if (v && ID_RE.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch { /* not a URL */ }
  return null;
}

/** Save a user-chosen video for a track. Returns the id, or null if the link wasn't recognised. */
export function setManualVideo(trackId: string, urlOrId: string): string | null {
  const id = parseVideoId(urlOrId);
  if (!id) return null;
  const c = readCache();
  c[trackId] = { id, manual: true, at: Date.now() };
  writeCache(c);
  return id;
}

export function clearMatch(trackId: string) {
  const c = readCache();
  delete c[trackId];
  writeCache(c);
}

interface SearchItem {
  id: { videoId?: string };
  snippet: { title: string; channelTitle: string };
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function scoreResult(item: SearchItem, track: Track): number {
  const title = norm(decodeEntities(item.snippet.title));
  const channel = norm(decodeEntities(item.snippet.channelTitle));
  const rawChannel = item.snippet.channelTitle;
  const songTitle = norm(track.title);
  const artist = norm(track.artist);
  let score = 0;
  if (songTitle && title.includes(songTitle)) score += 5;
  if (artist && (title.includes(artist) || channel.includes(artist))) score += 3;
  if (/ - Topic$/i.test(rawChannel)) score += 4; // auto-generated "Artist - Topic" channels carry the album audio
  if (artist && channel === artist) score += 2;
  if (/\bofficial (audio|video|music video)\b/.test(title)) score += 2;
  if (/\bvevo\b/.test(channel)) score += 1;
  for (const bad of ['live', 'cover', 'remix', 'karaoke', 'instrumental', 'sped up', 'slowed', 'reverb', 'nightcore', '8d', 'lyrics']) {
    const inResult = new RegExp(`\\b${bad}\\b`).test(title);
    const inTrack = new RegExp(`\\b${bad}\\b`).test(songTitle);
    if (inResult && !inTrack) score -= bad === 'lyrics' ? 1 : 4;
  }
  return score;
}

const inflight = new Map<string, Promise<string | null>>();

/**
 * Resolve a video id for a track: track.youtubeId → cache → API search (if a key is set).
 * Returns null when nothing suitable was found (or no key and nothing cached).
 */
export async function findVideoId(track: Track): Promise<string | null> {
  if (track.youtubeId && ID_RE.test(track.youtubeId)) return track.youtubeId;
  const cached = getCachedVideoId(track.id);
  if (cached !== undefined) return cached;
  const key = apiKey();
  if (!key) return null;
  const existing = inflight.get(track.id);
  if (existing) return existing;

  const job = (async () => {
    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      maxResults: '5',
      q: `${track.artist} - ${track.title} official audio`,
      key,
    });
    try {
      const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
      if (!res.ok) {
        // Quota exceeded / bad key: don't cache, so it can be retried later.
        return null;
      }
      const data = (await res.json()) as { items?: SearchItem[] };
      const items = (data.items ?? []).filter((i) => i.id.videoId);
      let best: { id: string; score: number } | null = null;
      for (const it of items) {
        const sc = scoreResult(it, track);
        if (!best || sc > best.score) best = { id: it.id.videoId!, score: sc };
      }
      const c = readCache();
      const id = best && best.score >= 3 ? best.id : null;
      c[track.id] = { id: id ?? NO_MATCH, at: Date.now() };
      writeCache(c);
      return id;
    } catch {
      return null; // offline etc. — not cached
    } finally {
      inflight.delete(track.id);
    }
  })();
  inflight.set(track.id, job);
  return job;
}

/** YouTube video thumbnail, used as cover art for YouTube-only songs. */
export function ytThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}
