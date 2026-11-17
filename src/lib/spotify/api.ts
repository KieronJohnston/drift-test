// Small typed wrapper around the Spotify Web API.
// - Adds the Bearer token, refreshes once on 401, waits out one 429 (Retry-After).
// - Throws SpotifyApiError with a readable message.
import { getAccessToken } from './auth';

const BASE = 'https://api.spotify.com/v1';

export class SpotifyApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function readable(status: number, apiMessage?: string): string {
  if (status === 401) return 'Spotify sign-in expired. Please connect again.';
  if (status === 403) return apiMessage ? `Spotify refused this request: ${apiMessage}` : 'Spotify refused this request (this app may not have access to it).';
  if (status === 404) return 'Spotify could not find that item.';
  if (status === 429) return 'Spotify is rate-limiting requests. Try again in a minute.';
  if (status >= 500) return 'Spotify is having trouble right now. Try again shortly.';
  return apiMessage ? `Spotify error: ${apiMessage}` : `Spotify error (HTTP ${status}).`;
}

export async function spotifyFetch<T>(pathOrUrl: string, init: RequestInit = {}): Promise<T> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${BASE}${pathOrUrl}`;
  let refreshed = false;
  let waited = false;
  for (;;) {
    const token = await getAccessToken(refreshed);
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (res.status === 401 && !refreshed) { refreshed = true; continue; }
    if (res.status === 429 && !waited) {
      waited = true;
      const secs = Number(res.headers.get('Retry-After') ?? '2');
      await sleep(Math.min(30, Number.isFinite(secs) ? secs : 2) * 1000 + 250);
      continue;
    }
    if (!res.ok) {
      let msg: string | undefined;
      try {
        const body = await res.json() as { error?: { message?: string } | string; error_description?: string };
        msg = typeof body.error === 'string' ? body.error_description ?? body.error : body.error?.message;
      } catch { /* no JSON body */ }
      throw new SpotifyApiError(res.status, readable(res.status, msg));
    }
    if (res.status === 204 || res.status === 202) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

// ---------- API shapes (only the fields Drift uses) ----------
export interface SpImage { url: string; width?: number | null; height?: number | null }
export interface SpArtistLite { id: string | null; name: string; uri?: string }
export interface SpAlbumLite { id: string | null; name: string; images?: SpImage[]; release_date?: string }
export interface SpTrack {
  id: string | null;
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  is_local?: boolean;
  type?: string; // 'track' | 'episode'
  artists: SpArtistLite[];
  album: SpAlbumLite;
}
export interface SpArtist { id: string; name: string; genres?: string[]; images?: SpImage[]; uri: string }
export interface SpUser { id: string; display_name?: string | null; email?: string; product?: string; country?: string; images?: SpImage[] }
export interface SpPlaylist {
  id: string;
  name: string;
  description?: string | null;
  owner: { id: string; display_name?: string | null };
  collaborative?: boolean;
  public?: boolean | null;
  images?: SpImage[] | null;
  tracks?: { total: number; href?: string } | null;
  items?: { total: number; href?: string } | null;
}
interface Paging<T> { items: T[]; next: string | null; total: number; limit: number; offset: number }
interface SavedTrackItem { added_at: string; track: SpTrack | null }
interface PlaylistItem { added_at?: string; is_local?: boolean; track?: SpTrack | null; item?: SpTrack | null }
export interface RecentlyPlayedItem { played_at: string; track: SpTrack }
export type TimeRange = 'short_term' | 'medium_term' | 'long_term';

async function paginate<T>(first: string, onPage?: (got: number, total: number) => void): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = first;
  while (next) {
    const page: Paging<T> = await spotifyFetch<Paging<T>>(next);
    out.push(...page.items);
    onPage?.(out.length, page.total);
    next = page.next;
  }
  return out;
}

// ---------- endpoints ----------
export function getMe(): Promise<SpUser> {
  return spotifyFetch<SpUser>('/me');
}

export async function getSavedTracks(onPage?: (got: number, total: number) => void): Promise<{ addedAt: string; track: SpTrack }[]> {
  const items = await paginate<SavedTrackItem>('/me/tracks?limit=50', onPage);
  return items.filter((i): i is { added_at: string; track: SpTrack } => !!i.track && !i.track.is_local && (i.track.type ?? 'track') === 'track')
    .map((i) => ({ addedAt: i.added_at, track: i.track }));
}

export function getMyPlaylists(onPage?: (got: number, total: number) => void): Promise<SpPlaylist[]> {
  return paginate<SpPlaylist>('/me/playlists?limit=50', onPage);
}

/**
 * Songs in a playlist. Skips local files and podcast episodes.
 * Spotify can refuse item access for playlists the user doesn't own (403/404); those return null so callers can skip them.
 */
export async function getPlaylistItems(playlistId: string): Promise<SpTrack[] | null> {
  try {
    const items = await paginate<PlaylistItem>(`/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100&additional_types=track`);
    const out: SpTrack[] = [];
    for (const it of items) {
      const t = it.track ?? it.item ?? null;
      if (!t || it.is_local || t.is_local || (t.type ?? 'track') !== 'track' || !t.uri?.startsWith('spotify:track:')) continue;
      out.push(t);
    }
    return out;
  } catch (e) {
    if (e instanceof SpotifyApiError && (e.status === 403 || e.status === 404)) return null;
    throw e;
  }
}

export async function getRecentlyPlayed(): Promise<RecentlyPlayedItem[]> {
  const page = await spotifyFetch<{ items: RecentlyPlayedItem[] }>('/me/player/recently-played?limit=50');
  return (page?.items ?? []).filter((i) => i.track && (i.track.type ?? 'track') === 'track' && !i.track.is_local);
}

export async function getTopTracks(range: TimeRange = 'medium_term', limit = 50): Promise<SpTrack[]> {
  const page = await spotifyFetch<Paging<SpTrack>>(`/me/top/tracks?time_range=${range}&limit=${limit}`);
  return page?.items ?? [];
}

export async function getTopArtists(range: TimeRange = 'medium_term', limit = 50): Promise<SpArtist[]> {
  const page = await spotifyFetch<Paging<SpArtist>>(`/me/top/artists?time_range=${range}&limit=${limit}`);
  return page?.items ?? [];
}

/** Catalogue search. Development-mode apps get at most 10 results per request (Spotify, Feb 2026). */
export interface SearchPage { items: SpTrack[]; total: number; offset: number; hasMore: boolean }

/** Search the Spotify catalogue. Development-mode apps get at most 10 items per request, so page with `offset`. */
export async function searchTracks(q: string, limit = 10, offset = 0, signal?: AbortSignal): Promise<SpTrack[]> {
  return (await searchTracksPage(q, offset, limit, signal)).items;
}

export async function searchTracksPage(q: string, offset = 0, limit = 10, signal?: AbortSignal): Promise<SearchPage> {
  if (!q.trim()) return { items: [], total: 0, offset, hasMore: false };
  const params = new URLSearchParams({ q, type: 'track', limit: String(Math.min(10, limit)), offset: String(Math.max(0, offset)) });
  const res = await spotifyFetch<{ tracks?: Paging<SpTrack> }>(`/search?${params.toString()}`, { signal });
  const page = res?.tracks;
  const items = page?.items ?? [];
  const total = page?.total ?? items.length;
  return { items, total, offset, hasMore: !!page?.next && offset + items.length < Math.min(total, 1000) };
}

const idFromUri = (uriOrId: string) => uriOrId.replace(/^spotify:track:/, '');

export async function saveTrack(uriOrId: string): Promise<void> {
  await spotifyFetch<void>(`/me/tracks?ids=${encodeURIComponent(idFromUri(uriOrId))}`, { method: 'PUT' });
}

export async function removeSavedTrack(uriOrId: string): Promise<void> {
  await spotifyFetch<void>(`/me/tracks?ids=${encodeURIComponent(idFromUri(uriOrId))}`, { method: 'DELETE' });
}

/* ---------- Artist & album pages ----------
   Development-mode apps (Feb 2026): artist top tracks and batch lookups are removed, so artist pages
   use GET /artists/{id}, GET /artists/{id}/albums (paged 10 at a time) and catalogue search for songs. */

export interface SpSimpleAlbum {
  id: string; name: string; images?: SpImage[]; release_date?: string; total_tracks?: number;
  album_type?: string; album_group?: string; artists?: SpArtistLite[];
}
export interface SpAlbumTrack { id: string | null; uri: string; name: string; duration_ms: number; explicit: boolean; track_number?: number; disc_number?: number; artists: SpArtistLite[] }
export interface SpAlbumFull extends SpSimpleAlbum { tracks?: Paging<SpAlbumTrack> }

export function getArtist(id: string): Promise<SpArtist> {
  return spotifyFetch<SpArtist>(`/artists/${encodeURIComponent(id)}`);
}

export async function getArtistAlbums(id: string, offset = 0): Promise<{ items: SpSimpleAlbum[]; hasMore: boolean }> {
  const params = new URLSearchParams({ include_groups: 'album,single', limit: '10', offset: String(offset) });
  const res = await spotifyFetch<Paging<SpSimpleAlbum>>(`/artists/${encodeURIComponent(id)}/albums?${params}`);
  const items = (res?.items ?? []).filter(Boolean);
  return { items, hasMore: !!res?.next && offset + items.length < (res?.total ?? 0) };
}

/** Full album including every track (follows the tracks paging). */
export async function getAlbum(id: string): Promise<SpAlbumFull> {
  const album = await spotifyFetch<SpAlbumFull>(`/albums/${encodeURIComponent(id)}`);
  const tracks = album.tracks;
  if (tracks?.next) {
    let next: string | null = tracks.next;
    while (next) {
      const page: Paging<SpAlbumTrack> = await spotifyFetch<Paging<SpAlbumTrack>>(next);
      tracks.items.push(...(page.items ?? []));
      next = page.next;
    }
  }
  return album;
}

/** Find an artist by name: exact (case-insensitive) match among the first results, else the first result. */
export async function searchArtistByName(name: string): Promise<SpArtist | null> {
  const params = new URLSearchParams({ q: name, type: 'artist', limit: '5' });
  const res = await spotifyFetch<{ artists?: Paging<SpArtist> }>(`/search?${params}`);
  const items = (res?.artists?.items ?? []).filter(Boolean);
  const lower = name.trim().toLowerCase();
  return items.find((a) => a.name.toLowerCase() === lower) ?? items[0] ?? null;
}
