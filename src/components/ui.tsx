// Small shared building blocks used across pages.
import { useState, useRef, useEffect } from 'react';
import type { Play, Playlist, Source, Track } from '../types';
import { localArt } from '../lib/localArt';
import { ytThumb } from '../lib/youtube/match';
import { useDrift } from '../store/useDrift';
import { Icon } from './Icon';
import { promptText, toast } from './Dialog';

/** Drift's slider (thin line, glowing thumb). Use for every range input. */
export function Slider({ value, min = 0, max = 1, step, onChange, style, className, ...rest }:
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & {
    value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void;
  }) {
  const span = max - min;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0;
  return (
    <input {...rest} type="range" min={min} max={max} step={step} value={value} className={className}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ ...style, ['--fill' as string]: `${pct}%` } as React.CSSProperties} />
  );
}

export function formatMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(2).replace(/\.?0+$/, '')}K`;
  return String(n);
}

const SOURCE_LABEL: Record<Source, string> = { spotify: 'Spotify', local: 'Local', youtube: 'YouTube' };
const SOURCE_VAR: Record<Source, string> = { spotify: 'var(--badge-spotify)', local: 'var(--badge-local)', youtube: 'var(--badge-youtube)' };

export function SourceBadge({ source }: { source: Source }) {
  const c = SOURCE_VAR[source];
  return (
    <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 5px', borderRadius: 4, border: `1px solid ${c}`, color: c, whiteSpace: 'nowrap', lineHeight: 1.4 }}>
      {SOURCE_LABEL[source]}
    </span>
  );
}

/** Letter tile used when there's no art (or it fails to load). */
function LetterTile({ hue, label, style, fontSize }: { hue: number; label: string; style: React.CSSProperties; fontSize: number | string }) {
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'dark';
  const bg = theme === 'light' ? `hsl(${hue} 45% 88%)` : `hsl(${hue} 22% 18%)`;
  const fg = theme === 'light' ? `hsl(${hue} 45% 35%)` : `hsl(${hue} 60% 72%)`;
  return (
    <div aria-hidden style={{ ...style, background: bg, color: fg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-head)', fontWeight: 700, fontSize, userSelect: 'none' }}>
      {label.replace(/^The /, '').replace(/^Sample (Artist |Album |Song |Playlist: ?)?/, '').charAt(0).toUpperCase()}
    </div>
  );
}

/** Image that fades in, and reports failure so the caller can fall back. */
function ArtImg({ src, onFail }: { src: string; onFail: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img src={src} alt="" loading="lazy" decoding="async" draggable={false}
      onLoad={() => setLoaded(true)} onError={onFail}
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: loaded ? 1 : 0, transition: 'opacity 200ms ease' }} />
  );
}

/**
 * Cover art box. Shows `src` (or a 2×2 mosaic of `mosaic`) when given, otherwise a generated letter tile.
 * Decorative: titles are always shown next to covers.
 */
export function Cover({ hue = 220, label = '', size, radius = 'var(--radius-thumb)', round, fill, src, mosaic }: {
  hue?: number; label?: string; size?: number; radius?: string; round?: boolean; fill?: boolean; src?: string; mosaic?: string[];
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const box: React.CSSProperties = fill
    ? { width: '100%', aspectRatio: '1 / 1' }
    : { width: size ?? 40, height: size ?? 40, flex: 'none' };
  const r = round ? 999 : radius;
  const fontSize = fill ? 'clamp(24px, 6vw, 64px)' : Math.max(11, (size ?? 40) * 0.38);
  const tiles = (mosaic ?? []).filter(Boolean).slice(0, 4);
  if (src && failed !== src) {
    return (
      <div aria-hidden style={{ ...box, borderRadius: r, overflow: 'hidden', background: 'var(--surface)' }}>
        <ArtImg key={src} src={src} onFail={() => setFailed(src)} />
      </div>
    );
  }
  if (tiles.length === 4) {
    return (
      <div aria-hidden style={{ ...box, borderRadius: r, overflow: 'hidden', background: 'var(--surface)', display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' }}>
        {tiles.map((u, i) => <div key={i} style={{ minWidth: 0, minHeight: 0, overflow: 'hidden' }}><ArtImg src={u} onFail={() => undefined} /></div>)}
      </div>
    );
  }
  if (tiles.length > 0) {
    return (
      <div aria-hidden style={{ ...box, borderRadius: r, overflow: 'hidden', background: 'var(--surface)' }}>
        <ArtImg src={tiles[0]} onFail={() => undefined} />
      </div>
    );
  }
  return <LetterTile hue={hue} label={label} fontSize={fontSize} style={{ ...box, borderRadius: r }} />;
}

/** Best art URL for a track: its own art, embedded local-file art, or a YouTube thumbnail. */
export function trackArt(t: Track | null | undefined, large = false): string | undefined {
  if (!t) return undefined;
  if (large && t.artUrlLarge) return t.artUrlLarge;
  if (t.artUrl) return t.artUrl;
  const local = localArt.get(t.id);
  if (local) return local;
  if (t.youtubeId) return ytThumb(t.youtubeId);
  return undefined;
}

export function TrackCover({ track, size = 40, fill, radius, large }: { track: Track; size?: number; fill?: boolean; radius?: string; large?: boolean }) {
  return <Cover hue={track.hue} label={track.title} size={size} fill={fill} radius={radius} src={trackArt(track, large ?? !!fill)} />;
}

/** Playlist cover: its own art (Spotify), else a mosaic of its songs' art, else a letter tile. */
export function PlaylistCover({ playlist, tracks, size = 40, fill, radius }: { playlist: Playlist; tracks: Record<string, Track>; size?: number; fill?: boolean; radius?: string }) {
  const mosaic: string[] = [];
  if (!playlist.artUrl) {
    const seen = new Set<string>();
    for (const id of playlist.trackIds) {
      const u = trackArt(tracks[id]);
      if (u && !seen.has(u)) { seen.add(u); mosaic.push(u); }
      if (mosaic.length >= 4) break;
    }
  }
  return <Cover hue={playlist.hue} label={playlist.name} size={size} fill={fill} radius={radius} src={playlist.artUrl} mosaic={mosaic.length >= 4 ? mosaic : mosaic.slice(0, 1)} />;
}

/** Artist image: no artist-image API is available, so use art from one of their songs (shown round). */
export function artistArt(artist: string, tracks: Record<string, Track> | Track[], plays?: Play[]): string | undefined {
  const list = Array.isArray(tracks) ? tracks : Object.values(tracks);
  const theirs = list.filter((t) => t.artist === artist && trackArt(t));
  if (!theirs.length) return undefined;
  if (plays?.length) {
    const counts = new Map<string, number>();
    for (const p of plays) if (p.master_metadata_album_artist_name === artist && p.trackId) counts.set(p.trackId, (counts.get(p.trackId) ?? 0) + 1);
    theirs.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  }
  return trackArt(theirs[0]);
}

export function ArtistCover({ artist, hue = 220, tracks, plays, size = 40, fill, src }: { artist: string; hue?: number; tracks: Record<string, Track> | Track[]; plays?: Play[]; size?: number; fill?: boolean; src?: string }) {
  return <Cover hue={hue} label={artist} size={size} fill={fill} round src={src ?? artistArt(artist, tracks, plays)} />;
}

/** "+ Playlist" button with a small menu of playlists. Adding a song steers Smart Flow. */
export function AddToPlaylist({ trackId, compact, onAdded }: { trackId: string; compact?: boolean; onAdded?: (playlistId: string) => void }) {
  const playlists = useDrift((s) => s.playlists);
  const addToPlaylist = useDrift((s) => s.addToPlaylist);
  const createPlaylist = useDrift((s) => s.createPlaylist);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inAny = playlists.some((p) => p.trackIds.includes(trackId));
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className={`pill sm ${inAny ? 'active' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {inAny ? <><Icon name="check" size={14} />{compact ? '' : ' Added'}</> : <><Icon name="plus" size={14} />{compact ? '' : ' Playlist'}</>}
        {compact && <span className="sr-only">{inAny ? 'In a playlist' : 'Add to playlist'}</span>}
      </button>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, minWidth: 220, background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 12, padding: 6, boxShadow: '0 12px 32px rgba(0,0,0,0.35)' }}>
          <div className="eyebrow" style={{ padding: '6px 10px' }}>Add to playlist</div>
          {playlists.map((p) => {
            const has = p.trackIds.includes(trackId);
            return (
              <button key={p.id} role="menuitem" type="button" disabled={has}
                onClick={() => { addToPlaylist(p.id, trackId); onAdded?.(p.id); setOpen(false); toast(`Added to ${p.name}`); }}
                style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 8, padding: '8px 10px', border: 'none', background: 'transparent', borderRadius: 8, cursor: has ? 'default' : 'pointer', textAlign: 'left', color: has ? 'var(--text-muted)' : 'var(--text)', fontSize: 13 }}>
                <span className="truncate" style={{ flex: 1 }}>{p.name}</span>{has && <Icon name="check" size={14} />}
              </button>
            );
          })}
          <button role="menuitem" type="button"
            onClick={async () => {
              setOpen(false);
              const name = await promptText({ title: 'New playlist', label: 'Playlist name', placeholder: 'e.g. Late nights', confirmText: 'Create' });
              if (!name?.trim()) return;
              const id = createPlaylist(name.trim());
              addToPlaylist(id, trackId);
              onAdded?.(id);
              toast(`Added to ${name.trim()}`);
            }}
            style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 8, padding: '8px 10px', border: 'none', borderTop: '1px solid var(--hairline)', background: 'transparent', cursor: 'pointer', color: 'var(--accent)', fontSize: 13, marginTop: 4 }}>
            <Icon name="plus" size={14} /> New playlist
          </button>
        </div>
      )}
    </div>
  );
}

/** Standard song row used in lists (Library, Search, Similar, Stats). */
export function TrackRow({ track, index, right, reason, playlistId }: { track: Track; index?: number; right?: React.ReactNode; reason?: string; playlistId?: string }) {
  const playTrack = useDrift((s) => s.playTrack);
  const currentId = useDrift((s) => s.currentId);
  const playing = currentId === track.id;
  return (
    <div className="list-row">
      {index != null && <span style={{ width: 24, fontFamily: 'var(--font-head)', fontSize: 13, color: 'var(--text-muted)' }}>{index}</span>}
      <button type="button" onClick={() => playTrack(track.id, { playlistId })} aria-label={`Play ${track.title}`}
        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }}>
        <TrackCover track={track} />
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="truncate" style={{ fontWeight: 600, color: playing ? 'var(--accent)' : 'var(--text)' }}>{track.title}</span>
            {track.sources.map((s) => <SourceBadge key={s} source={s} />)}
          </div>
          <div className="truncate muted" style={{ fontSize: 12, marginTop: 2 }}>{track.artist}{reason ? ` · ${reason}` : ''}</div>
        </div>
      </button>
      {right}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div style={{ padding: '24px 0', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {body && <div className="muted" style={{ fontSize: 13, lineHeight: 1.6, maxWidth: 520 }}>{body}</div>}
      {action}
    </div>
  );
}
