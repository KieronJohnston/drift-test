// Core data model shared by every page.

export type Source = 'spotify' | 'local' | 'youtube';

/** Audio features used by Smart Flow. 0..1 except tempo (BPM). Optional: not every source provides them. */
export interface AudioFeatures {
  tempo?: number;
  energy?: number;
  valence?: number; // mood: 0 = sad/dark, 1 = happy/bright
  danceability?: number;
  /** Average loudness in dB (negative, e.g. -7), from song analysis. Used by "Normalise volume". */
  loudness?: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  /** Where this track can play from, in no particular order. Playback order comes from settings.sourceOrder. */
  sources: Source[];
  spotifyUri?: string;
  youtubeId?: string;
  /** Key into the local file registry (see lib/localFiles.ts). */
  localFileId?: string;
  genres?: string[];
  features?: AudioFeatures;
  explicit?: boolean;
  /** When Drift last asked ReccoBeats / Last.fm about this song (so failures aren't retried every launch). */
  featuresCheckedAt?: string;
  /** Version of the sound lookup (2 = includes loudness). */
  featuresV?: number;
  genresCheckedAt?: string;
  /** Album art (~300px) and a large version (~640px). Generated letter tile is the fallback. */
  artUrl?: string;
  artUrlLarge?: string;
  /** Hue 0..360 used for the generated placeholder cover. */
  hue: number;
  addedAt?: string; // ISO date
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  trackIds: string[];
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
  /** Imported from Spotify vs created in Drift. */
  origin: 'drift' | 'spotify';
  hue: number;
  /** Cover image (Spotify playlists). Drift playlists use a mosaic of their songs' art. */
  artUrl?: string;
}

/**
 * One listen. Field names follow Spotify's Extended Streaming History export so imported
 * files and plays recorded by Drift can be stored side by side.
 */
export interface Play {
  ts: string; // ISO time the stream ENDED (UTC)
  ms_played: number;
  master_metadata_track_name: string | null;
  master_metadata_album_artist_name: string | null;
  master_metadata_album_album_name: string | null;
  spotify_track_uri: string | null;
  reason_start?: string | null;
  reason_end?: string | null;
  shuffle?: boolean | null;
  skipped?: boolean | null;
  /** Drift-only: which source played it, and the Drift track id when known. */
  source?: Source;
  trackId?: string;
  /** True when Drift itself recorded this play (vs imported from a Spotify export). */
  drift?: boolean;
}

export type TimeRange = '4w' | '6m' | 'all';

export type AccentName = 'blue' | 'lavender' | 'coral' | 'amber' | 'rose' | 'ice' | 'silver' | 'white';

export type FlowMode = 'balanced' | 'close' | 'explore';

export interface Settings {
  displayName: string;
  username: string;
  accent: AccentName;
  sourceOrder: Source[];
  enabledSources: Record<Source, boolean>;
  shuffleDefault: boolean;
  crossfadeSec: number;
  normalise: boolean;
  /** Target loudness when normalise is on. */
  normaliseLevel: 'quiet' | 'normal' | 'loud';
  autoFollow: boolean;
  flowMode: FlowMode;
  playlistsSteer: boolean;
  playlistFirst: boolean;
  allowYoutubeOnly: boolean;
  hideExplicit: boolean;
  countPlayAfterSec: number;
  hasOnboarded: boolean;
  /** Mood picked on the welcome screen. Only nudges Smart Flow once a song is playing; never starts playback. */
  startMood: string | null;
}

export interface QueueItem {
  trackId: string;
  /** Why it's in the queue: shown in Up next. */
  reason: string;
  from: 'playlist' | 'flow' | 'manual';
}
