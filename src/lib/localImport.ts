// Add local music files. Files stay on this device: we keep File objects in memory (localFiles registry)
// and only store metadata (title, artist, features...) in the app's library.
//  - Chrome/Edge: showDirectoryPicker() — pick a folder once, walk it recursively.
//  - Firefox/Safari: <input type="file" webkitdirectory multiple> fallback — re-select each visit.
import { parseBlob } from 'music-metadata';
import type { Track } from '../types';
import { registerLocalFile, supportsFolderPicker } from './localFiles';

import { localArt } from './localArt';
export { localArt };
import { hashHue, matchKey } from './spotifyImport';

export const AUDIO_EXT = /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i;

export { supportsFolderPicker };

export interface LocalFileProgress {
  name: string;
  state: 'queued' | 'reading' | 'added' | 'merged' | 'failed';
}

export interface LocalImportResult {
  added: Track[];
  merged: Track[];
  failed: string[];
}

// Minimal typing for the File System Access API (not in the default DOM lib everywhere).
interface FsHandle { kind: 'file' | 'directory'; name: string }
interface FsFileHandle extends FsHandle { kind: 'file'; getFile(): Promise<File> }
interface FsDirHandle extends FsHandle { kind: 'directory'; values(): AsyncIterable<FsFileHandle | FsDirHandle> }

async function walk(dir: FsDirHandle, out: File[], depth = 0): Promise<void> {
  if (depth > 12) return;
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') {
      if (AUDIO_EXT.test(entry.name)) out.push(await entry.getFile());
    } else {
      await walk(entry, out, depth + 1);
    }
  }
}

/** Chrome/Edge: ask for a folder and collect its audio files. Returns null if the user cancels. */
export async function pickFolderFiles(): Promise<File[] | null> {
  const picker = (window as unknown as { showDirectoryPicker?: (o?: { mode?: string; id?: string }) => Promise<FsDirHandle> }).showDirectoryPicker;
  if (!picker) return null;
  try {
    const dir = await picker({ mode: 'read', id: 'drift-music' });
    const files: File[] = [];
    await walk(dir, files);
    return files;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return null;
    throw e;
  }
}

/** Fallback: filter a FileList from <input type="file" webkitdirectory multiple>. */
export function filesFromInput(list: FileList | null): File[] {
  if (!list) return [];
  return Array.from(list).filter((f) => AUDIO_EXT.test(f.name));
}

function guessFromFilename(name: string): { title: string; artist: string } {
  const base = name.replace(AUDIO_EXT, '').replace(/^\d+[\s._-]+/, '');
  const parts = base.split(/\s+-\s+/);
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  return { artist: 'Unknown artist', title: base.trim() };
}

const fileId = (f: File) => `local:${f.name}:${f.size}:${f.lastModified}`;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r));

/**
 * Read tags for each file and produce Track entries. Matches existing library tracks by title+artist
 * (e.g. a song already imported from Spotify) and merges instead of duplicating.
 */
export async function importLocalFiles(
  files: File[],
  existing: Record<string, Track>,
  onProgress?: (index: number, p: LocalFileProgress) => void,
): Promise<LocalImportResult> {
  const byKey = new Map<string, Track>();
  for (const t of Object.values(existing)) byKey.set(matchKey(t.title, t.artist), t);
  const added: Track[] = [];
  const merged: Track[] = [];
  const failed: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress?.(i, { name: f.name, state: 'reading' });
    try {
      let title: string | undefined, artist: string | undefined, album: string | undefined, genre: string[] | undefined, durationMs = 0;
      let pendingArt: string | undefined;
      try {
        const meta = await parseBlob(f, { duration: true });
        const pic = meta.common.picture?.[0];
        if (pic?.data?.length) pendingArt = URL.createObjectURL(new Blob([pic.data as BlobPart], { type: pic.format || 'image/jpeg' }));
        title = meta.common.title || undefined;
        artist = meta.common.artist || meta.common.albumartist || undefined;
        album = meta.common.album || undefined;
        genre = meta.common.genre?.map((g) => g.toLowerCase());
        durationMs = Math.round((meta.format.duration ?? 0) * 1000);
      } catch {
        // unreadable tags: fall back to the filename
      }
      const guess = guessFromFilename(f.name);
      title = title ?? guess.title;
      artist = artist ?? guess.artist;
      const id = fileId(f);
      registerLocalFile(id, f);

      const match = byKey.get(matchKey(title, artist));
      if (match) {
        const t: Track = {
          ...match,
          sources: match.sources.includes('local') ? match.sources : [...match.sources, 'local'],
          localFileId: id,
          durationMs: match.durationMs || durationMs,
          genres: match.genres?.length ? match.genres : genre,
        };
        merged.push(t);
        if (pendingArt && !t.artUrl) localArt.set(t.id, pendingArt);
        byKey.set(matchKey(title, artist), t);
        onProgress?.(i, { name: f.name, state: 'merged' });
      } else {
        const t: Track = {
          id, title, artist, album: album ?? '', durationMs: durationMs || 210000,
          sources: ['local'], localFileId: id, genres: genre, hue: hashHue(`${title}|${artist}`),
          addedAt: new Date().toISOString(),
        };
        added.push(t);
        if (pendingArt) localArt.set(t.id, pendingArt);
        byKey.set(matchKey(title, artist), t);
        onProgress?.(i, { name: f.name, state: 'added' });
      }
    } catch {
      failed.push(f.name);
      onProgress?.(i, { name: f.name, state: 'failed' });
    }
    if (i % 3 === 2) await yieldToUi();
  }
  return { added, merged, failed };
}
