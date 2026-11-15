// Registry of local audio files the user has added this session.
// Files never leave the device. The Import page fills this (folder picker on Chrome/Edge,
// file input fallback elsewhere) and creates matching Track entries with localFileId set.
const files = new Map<string, File>();
const urls = new Map<string, string>();

export function registerLocalFile(id: string, file: File) {
  files.set(id, file);
}

export function hasLocalFile(id: string | undefined): boolean {
  return !!id && files.has(id);
}

/** Object URL for playback (created lazily, reused). */
export function localFileUrl(id: string): string | null {
  const f = files.get(id);
  if (!f) return null;
  let u = urls.get(id);
  if (!u) {
    u = URL.createObjectURL(f);
    urls.set(id, u);
  }
  return u;
}

export function getLocalFile(id: string): File | undefined {
  return files.get(id);
}

export function localFileCount(): number {
  return files.size;
}

export const supportsFolderPicker = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
