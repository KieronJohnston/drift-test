// Catalogue search: every song Drift can play, not just the user's library.
//  - Spotify catalogue (needs Spotify connected). Development-mode apps get at most 10 items
//    per request, so results are paged 10 at a time ("Show more").
//  - YouTube (optional, needs VITE_YOUTUBE_API_KEY) for songs that aren't on Spotify.
// Results are NOT added to the library just by appearing; call `ensureInStore(track)` when the
// user plays, queues or saves one, so the player and playlists can find it.
import { useEffect, useRef, useState } from 'react';
import { spotifyFetch, SpotifyApiError, type SpTrack, type SpImage } from './spotify/api';
import { trackFromSpotify, pickImages } from './spotify/sync';
import { ytThumb } from './youtube/match';
import { isConnected } from './spotify/auth';
import { hasApiKey } from './youtube/match';
import { hashHue } from './spotifyImport';
import { useDrift } from '../store/useDrift';
import type { Track } from '../types';

const PAGE = 10;

export interface CatalogArtist { id: string; name: string; hue: number; image?: string }
export interface CatalogAlbum { id: string; name: string; artist: string; hue: number; image?: string; year?: string }

interface SpArtistFull { id: string; name: string; images?: SpImage[] }
interface SpAlbumFull { id: string; name: string; images?: SpImage[]; release_date?: string; artists?: { name: string }[] }
interface Paging<T> { items: T[]; next: string | null; total: number }

/** Put a catalogue track into the store if it isn't there yet (keeps richer library entries). Returns the store id. */
export function ensureInStore(t: Track): string {
  const st = useDrift.getState();
  if (!st.tracks[t.id]) st.upsertTracks([{ ...t, addedAt: undefined }]);
  return t.id;
}

async function spotifyPage(q: string, offset: number, withGroups: boolean, signal: AbortSignal) {
  const type = withGroups ? 'track,artist,album' : 'track';
  const params = new URLSearchParams({ q, type, limit: String(PAGE), offset: String(offset) });
  const res = await spotifyFetch<{ tracks?: Paging<SpTrack>; artists?: Paging<SpArtistFull>; albums?: Paging<SpAlbumFull> }>(`/search?${params}`, { signal });
  const items = (res?.tracks?.items ?? []).filter((t) => t && t.uri && !t.is_local && t.type !== 'episode');
  const total = res?.tracks?.total ?? items.length;
  return {
    tracks: items.map((t) => trackFromSpotify(t)),
    hasMore: !!res?.tracks?.next && offset + PAGE < Math.min(total, 1000),
    artists: (res?.artists?.items ?? []).filter(Boolean).map((a) => ({ id: a.id, name: a.name, hue: hashHue(a.name), image: pickImages(a.images).small })),
    albums: (res?.albums?.items ?? []).filter(Boolean).map((a) => {
      const artist = a.artists?.[0]?.name ?? '';
      return { id: a.id, name: a.name, artist, hue: hashHue(`${a.name}|${artist}`), image: pickImages(a.images).small, year: a.release_date?.slice(0, 4) };
    }),
  };
}

interface YtItem { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }

const decode = (s: string) => {
  const el = document.createElement('textarea');
  el.innerHTML = s; // inert: textarea content is never parsed as markup
  return el.value;
};

async function youtubeSearch(q: string, signal: AbortSignal): Promise<Track[]> {
  const key = (import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined)?.trim();
  if (!key) return [];
  const params = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '5', q, key });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { items?: YtItem[] };
  return (body.items ?? []).filter((i) => i.id?.videoId).map((i) => {
    const raw = decode(i.snippet?.title ?? 'Unknown video');
    const channel = decode(i.snippet?.channelTitle ?? '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '');
    // "Artist - Title (Official Video)" → artist + title when the pattern is there.
    const m = raw.match(/^(.+?)\s+[-–]\s+(.+)$/);
    const title = (m ? m[2] : raw).replace(/\s*[([](official|lyric|audio|video|music video|hd|4k)[^)\]]*[)\]]/gi, '').trim();
    const artist = (m ? m[1] : channel) || 'YouTube';
    const id = `yt:${i.id!.videoId}`;
    return { id, title, artist, album: '', durationMs: 210000, sources: ['youtube'], youtubeId: i.id!.videoId, artUrl: ytThumb(i.id!.videoId!), artUrlLarge: ytThumb(i.id!.videoId!), hue: hashHue(`${title}|${artist}`) } as Track;
  });
}

export interface CatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'not-connected';
  tracks: Track[];
  artists: CatalogArtist[];
  albums: CatalogAlbum[];
  youtube: Track[];
  hasMore: boolean;
  loadingMore: boolean;
  error: string | null;
  loadMore: () => void;
}

/** Debounced catalogue search with paging and stale-request cancelling. */
export function useCatalogSearch(query: string): CatalogState {
  const [s, setS] = useState<Omit<CatalogState, 'loadMore'>>({ status: 'idle', tracks: [], artists: [], albums: [], youtube: [], hasMore: false, loadingMore: false, error: null });
  const ctrl = useRef<AbortController | null>(null);
  const offset = useRef(0);
  const q = query.trim();

  useEffect(() => {
    ctrl.current?.abort();
    if (!q) { setS({ status: 'idle', tracks: [], artists: [], albums: [], youtube: [], hasMore: false, loadingMore: false, error: null }); return; }
    const c = new AbortController();
    ctrl.current = c;
    setS((p) => (isConnected() ? { ...p, status: 'loading', error: null } : { ...p, status: 'not-connected', tracks: [], artists: [], albums: [], hasMore: false, error: null }));
    const timer = window.setTimeout(async () => {
      try {
        const [sp, yt] = await Promise.all([
          isConnected() ? spotifyPage(q, 0, true, c.signal) : Promise.resolve(null),
          hasApiKey() ? youtubeSearch(q, c.signal).catch(() => []) : Promise.resolve([] as Track[]),
        ]);
        if (c.signal.aborted) return;
        offset.current = 0;
        if (!sp) { setS((p) => ({ ...p, status: 'not-connected', youtube: yt })); return; }
        setS({ status: 'ready', tracks: sp.tracks, artists: sp.artists, albums: sp.albums, youtube: yt, hasMore: sp.hasMore, loadingMore: false, error: null });
      } catch (e) {
        if (c.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
        setS((p) => ({ ...p, status: 'error', error: e instanceof SpotifyApiError || e instanceof Error ? e.message : 'Search failed. Try again.' }));
      }
    }, 350);
    return () => { window.clearTimeout(timer); c.abort(); };
  }, [q]);

  const loadMore = () => {
    if (s.loadingMore || !s.hasMore || !q) return;
    const c = ctrl.current ?? new AbortController();
    const next = offset.current + PAGE;
    setS((p) => ({ ...p, loadingMore: true }));
    spotifyPage(q, next, false, c.signal)
      .then((page) => {
        if (c.signal.aborted) return;
        offset.current = next;
        setS((p) => {
          const seen = new Set(p.tracks.map((t) => t.id));
          return { ...p, tracks: [...p.tracks, ...page.tracks.filter((t) => !seen.has(t.id))], hasMore: page.hasMore, loadingMore: false };
        });
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        setS((p) => ({ ...p, loadingMore: false, error: e instanceof Error ? e.message : 'Could not load more results.' }));
      });
  };

  return { ...s, loadMore };
}
