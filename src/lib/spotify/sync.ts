// Pull the user's Spotify library into Drift's data model. Does NOT touch the store:
// the caller merges the result (upsertTracks, importPlays, upsertPlaylists).
import type { Play, Playlist, Track } from '../../types';
import { hashHue } from '../spotifyImport';
import { getMe, getMyPlaylists, getPlaylistItems, getRecentlyPlayed, getSavedTracks, type SpTrack, type SpImage, type RecentlyPlayedItem } from './api';
import { setProfile, type SpotifyProfile } from './auth';

/** Pick a ~300px image and the largest one from a Spotify image list. */
export function pickImages(images: SpImage[] | null | undefined): { small?: string; large?: string } {
  const list = (images ?? []).filter((i) => i?.url);
  if (!list.length) return {};
  const sorted = list.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const large = sorted[0].url;
  const small = (sorted.find((i) => (i.width ?? 0) <= 320 && (i.width ?? 0) >= 200) ?? sorted[Math.min(1, sorted.length - 1)]).url;
  return { small, large };
}

/** For a re-sync: existing library tracks that can now gain album art. */
export function artPatches(tracks: Track[], existing: Record<string, Track>): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    const cur = existing[t.id];
    if (cur && t.artUrl && (cur.artUrl !== t.artUrl || cur.artUrlLarge !== t.artUrlLarge)) {
      out.push({ ...cur, artUrl: t.artUrl, artUrlLarge: t.artUrlLarge });
    }
  }
  return out;
}

export function trackFromSpotify(t: SpTrack, addedAt?: string): Track {
  const artist = t.artists?.[0]?.name ?? 'Unknown artist';
  const img = pickImages(t.album?.images);
  return {
    artUrl: img.small,
    artUrlLarge: img.large,
    id: t.uri,
    title: t.name,
    artist,
    album: t.album?.name ?? '',
    durationMs: t.duration_ms,
    sources: ['spotify'],
    spotifyUri: t.uri,
    explicit: t.explicit,
    hue: hashHue(`${t.name}|${artist}`),
    addedAt,
  };
}

export function playFromRecentlyPlayed(i: RecentlyPlayedItem): Play {
  const t = i.track;
  return {
    ts: new Date(i.played_at).toISOString(),
    // Spotify doesn't say how long it was played; assume the full song.
    ms_played: t.duration_ms,
    master_metadata_track_name: t.name,
    master_metadata_album_artist_name: t.artists?.[0]?.name ?? null,
    master_metadata_album_album_name: t.album?.name ?? null,
    spotify_track_uri: t.uri,
    reason_end: 'trackdone',
    skipped: false,
    source: 'spotify',
    trackId: t.uri,
  };
}

export interface SyncProgress {
  step: 'profile' | 'liked' | 'playlists' | 'playlist-items' | 'recent' | 'done';
  message: string;
  done?: number;
  total?: number;
}

export interface SyncResult {
  profile: SpotifyProfile;
  tracks: Track[];
  /** Spotify playlists as Drift playlists. id = `sp-pl:<spotify id>`. */
  playlists: Playlist[];
  /** Track ids of Liked Songs on Spotify (merge into Drift's "liked" playlist). */
  likedTrackIds: string[];
  /** Recently played (last 50) as plays. */
  plays: Play[];
  /** Playlists Spotify wouldn't let us read the songs of. */
  skippedPlaylists: string[];
}

export async function syncFromSpotify(onProgress?: (p: SyncProgress) => void): Promise<SyncResult> {
  const tracks = new Map<string, Track>();
  const add = (t: SpTrack, addedAt?: string) => {
    if (!t?.uri?.startsWith('spotify:track:')) return;
    const existing = tracks.get(t.uri);
    tracks.set(t.uri, existing ?? trackFromSpotify(t, addedAt));
  };

  onProgress?.({ step: 'profile', message: 'Reading your Spotify profile…' });
  const me = await getMe();
  const profile: SpotifyProfile = { id: me.id, displayName: me.display_name || me.id, product: me.product, imageUrl: me.images?.[0]?.url };
  setProfile(profile);

  onProgress?.({ step: 'liked', message: 'Fetching your Liked Songs…' });
  const saved = await getSavedTracks((done, total) => onProgress?.({ step: 'liked', message: `Fetching your Liked Songs… ${done}/${total}`, done, total }));
  for (const s of saved) add(s.track, s.addedAt);
  const likedTrackIds = saved.map((s) => s.track.uri);

  onProgress?.({ step: 'playlists', message: 'Fetching your playlists…' });
  const lists = await getMyPlaylists();
  const playlists: Playlist[] = [];
  const skippedPlaylists: string[] = [];
  const now = new Date().toISOString();
  for (let i = 0; i < lists.length; i++) {
    const pl = lists[i];
    if (!pl) continue;
    onProgress?.({ step: 'playlist-items', message: `Reading “${pl.name}” (${i + 1}/${lists.length})…`, done: i, total: lists.length });
    const items = await getPlaylistItems(pl.id);
    if (items === null) { skippedPlaylists.push(pl.name); continue; }
    for (const t of items) add(t);
    playlists.push({
      id: `sp-pl:${pl.id}`,
      name: pl.name,
      description: pl.description ? stripHtml(pl.description) : undefined,
      trackIds: Array.from(new Set(items.map((t) => t.uri))),
      createdAt: now,
      updatedAt: now,
      origin: 'spotify',
      hue: hashHue(pl.id),
      artUrl: pickImages(pl.images).small ?? pl.images?.[0]?.url,
    });
  }

  onProgress?.({ step: 'recent', message: 'Fetching recently played…' });
  let plays: Play[] = [];
  try {
    const recent = await getRecentlyPlayed();
    for (const r of recent) add(r.track);
    plays = recent.map(playFromRecentlyPlayed);
  } catch { /* recently played is a nice-to-have */ }

  onProgress?.({ step: 'done', message: `Synced ${tracks.size} songs and ${playlists.length} playlists.` });
  return { profile, tracks: Array.from(tracks.values()), playlists, likedTrackIds, plays, skippedPlaylists };
}

function stripHtml(s: string): string {
  // DOMParser builds an inert document (no scripts or image loads run), unlike innerHTML.
  const doc = new DOMParser().parseFromString(s, 'text/html');
  return (doc.body.textContent ?? '').trim();
}
