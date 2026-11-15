// Parse Spotify "Download your data" exports entirely in the browser (nothing is uploaded).
// Supports:
//  - Extended streaming history: Streaming_History_Audio_*.json (fields: ts, ms_played, master_metadata_*, spotify_track_uri, ...)
//  - Account data history: StreamingHistory_music_*.json / StreamingHistory*.json (fields: endTime "YYYY-MM-DD HH:mm", artistName, trackName, msPlayed)
//  - Account data playlists: Playlist*.json (playlists[].name, items[].track.{trackName, artistName, albumName, trackUri})
// Input can be a .zip of the export or individual .json files.
import JSZip from 'jszip';
import type { Play, Playlist, Track } from '../types';

export interface ImportProgress {
  filesRead: number;
  filesTotal: number;
  playsParsed: number;
  currentFile?: string;
}

export interface ParsedPlaylist {
  name: string;
  description?: string;
  /** Track ids (matching the tracks returned alongside). */
  trackIds: string[];
}

export interface SpotifyImportResult {
  plays: Play[];
  tracks: Track[];
  playlists: ParsedPlaylist[];
  filesUsed: string[];
  filesIgnored: string[];
  podcastEntriesSkipped: number;
  firstTs: string | null;
  lastTs: string | null;
}

export function hashHue(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.floor((((h >>> 0) * 0.6180339887) % 1) * 360);
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** Stable id for a song: Spotify URI when known, otherwise a title|artist slug. */
export function trackIdFor(title: string, artist: string, uri?: string | null): string {
  if (uri && uri.startsWith('spotify:track:')) return uri;
  return `sp:${slug(title)}|${slug(artist)}`;
}

/** Key used to match the same song across sources (Spotify vs local file). */
export function matchKey(title: string, artist: string): string {
  return `${slug(title)}|${slug(artist)}`;
}

type Kind = 'extended' | 'account' | 'playlist' | 'other';

function classify(name: string): Kind {
  const base = name.split('/').pop() ?? name;
  if (!/\.json$/i.test(base)) return 'other';
  if (/^Streaming_History_Audio/i.test(base) || /^endsong/i.test(base)) return 'extended';
  if (/^Streaming_History_Video/i.test(base)) return 'other';
  if (/^StreamingHistory/i.test(base)) return /podcast/i.test(base) ? 'other' : 'account';
  if (/^Playlist/i.test(base)) return 'playlist';
  return 'other';
}

interface RawFile { name: string; text: () => Promise<string> }

async function collectFiles(inputs: File[]): Promise<RawFile[]> {
  const out: RawFile[] = [];
  for (const f of inputs) {
    if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
      const zip = await JSZip.loadAsync(f);
      zip.forEach((path, entry) => {
        if (entry.dir) return;
        out.push({ name: path, text: () => entry.async('string') });
      });
    } else {
      out.push({ name: f.name, text: () => f.text() });
    }
  }
  return out;
}

/** Account data uses "YYYY-MM-DD HH:mm" in UTC. */
function accountTsToIso(endTime: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(endTime);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r));

export async function parseSpotifyExport(inputs: File[], onProgress?: (p: ImportProgress) => void): Promise<SpotifyImportResult> {
  const files = await collectFiles(inputs);
  const relevant = files.filter((f) => classify(f.name) !== 'other');
  const ignored = files.filter((f) => classify(f.name) === 'other').map((f) => f.name);
  // Prefer extended history: if both are present, account-data history only duplicates the last year.
  const hasExtended = relevant.some((f) => classify(f.name) === 'extended');

  const plays: Play[] = [];
  const tracks = new Map<string, Track>();
  const playlists: ParsedPlaylist[] = [];
  const used: string[] = [];
  let podcast = 0;
  let filesRead = 0;

  const noteTrack = (title: string, artist: string, album: string | null, uri: string | null, ms: number): string => {
    const id = trackIdFor(title, artist, uri);
    const prev = tracks.get(id);
    if (prev) {
      if (ms > prev.durationMs) prev.durationMs = ms;
      if (!prev.album && album) prev.album = album;
    } else {
      tracks.set(id, {
        id, title, artist, album: album ?? '', durationMs: Math.max(ms, 0),
        sources: ['spotify'], spotifyUri: uri ?? undefined, hue: hashHue(`${title}|${artist}`),
      });
    }
    return id;
  };

  for (const f of relevant) {
    const kind = classify(f.name);
    onProgress?.({ filesRead, filesTotal: relevant.length, playsParsed: plays.length, currentFile: f.name });
    if (kind === 'account' && hasExtended) { filesRead++; ignored.push(f.name); continue; }
    let data: unknown;
    try { data = JSON.parse(await f.text()); } catch { filesRead++; ignored.push(f.name); continue; }

    if (kind === 'extended' && Array.isArray(data)) {
      for (const e of data as Record<string, unknown>[]) {
        const title = e.master_metadata_track_name as string | null;
        const artist = e.master_metadata_album_artist_name as string | null;
        if (!title || !artist) { podcast++; continue; }
        const uri = (e.spotify_track_uri as string | null) ?? null;
        const ms = Number(e.ms_played) || 0;
        const album = (e.master_metadata_album_album_name as string | null) ?? null;
        const trackId = noteTrack(title, artist, album, uri, ms);
        plays.push({
          ts: String(e.ts), ms_played: ms,
          master_metadata_track_name: title, master_metadata_album_artist_name: artist,
          master_metadata_album_album_name: album, spotify_track_uri: uri,
          reason_start: (e.reason_start as string) ?? null, reason_end: (e.reason_end as string) ?? null,
          shuffle: (e.shuffle as boolean) ?? null, skipped: (e.skipped as boolean) ?? null,
          source: 'spotify', trackId,
        });
      }
      used.push(f.name);
    } else if (kind === 'account' && Array.isArray(data)) {
      for (const e of data as Record<string, unknown>[]) {
        const title = e.trackName as string | undefined;
        const artist = e.artistName as string | undefined;
        if (!title || !artist || title === 'Unknown Track') { podcast++; continue; }
        const ts = accountTsToIso(String(e.endTime ?? ''));
        if (!ts) continue;
        const ms = Number(e.msPlayed) || 0;
        const trackId = noteTrack(title, artist, null, null, ms);
        plays.push({
          ts, ms_played: ms,
          master_metadata_track_name: title, master_metadata_album_artist_name: artist,
          master_metadata_album_album_name: null, spotify_track_uri: null,
          skipped: null, source: 'spotify', trackId,
        });
      }
      used.push(f.name);
    } else if (kind === 'playlist' && data && typeof data === 'object') {
      const list = (data as { playlists?: unknown[] }).playlists;
      if (Array.isArray(list)) {
        for (const p of list as Record<string, unknown>[]) {
          const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
          const ids: string[] = [];
          for (const it of items) {
            const t = it.track as Record<string, unknown> | null | undefined;
            const title = t?.trackName as string | undefined;
            const artist = t?.artistName as string | undefined;
            if (!title || !artist) continue;
            const uri = (t?.trackUri as string | undefined) ?? null;
            ids.push(noteTrack(title, artist, (t?.albumName as string | undefined) ?? null, uri, 0));
          }
          if (p.name) playlists.push({ name: String(p.name), description: (p.description as string) || undefined, trackIds: ids });
        }
        used.push(f.name);
      }
    }
    filesRead++;
    onProgress?.({ filesRead, filesTotal: relevant.length, playsParsed: plays.length, currentFile: f.name });
    await yieldToUi();
  }

  // Tracks only known from playlists have no duration yet; give a neutral 3:30 estimate.
  for (const t of tracks.values()) if (!t.durationMs) t.durationMs = 210000;

  plays.sort((a, b) => a.ts.localeCompare(b.ts));
  return {
    plays, tracks: Array.from(tracks.values()), playlists, filesUsed: used, filesIgnored: ignored,
    podcastEntriesSkipped: podcast, firstTs: plays[0]?.ts ?? null, lastTs: plays[plays.length - 1]?.ts ?? null,
  };
}

/** Helper for the page: turn parsed playlists into store Playlist objects. */
export function toStorePlaylist(p: ParsedPlaylist): Omit<Playlist, 'id'> {
  const now = new Date().toISOString();
  return { name: p.name, description: p.description, trackIds: p.trackIds, createdAt: now, updatedAt: now, origin: 'spotify', hue: hashHue(p.name) };
}
