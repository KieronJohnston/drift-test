// Small shared building blocks used across pages.
import { useState, useRef, useEffect } from 'react';
import type { Source, Track } from '../types';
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

/** Generated placeholder cover: a tinted tile with the first letter. No external images. */
export function Cover({ hue = 220, label = '', size, radius = 'var(--radius-thumb)', round, fill }: { hue?: number; label?: string; size?: number; radius?: string; round?: boolean; fill?: boolean }) {
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'dark';
  const bg = theme === 'light' ? `hsl(${hue} 45% 88%)` : `hsl(${hue} 22% 18%)`;
  const fg = theme === 'light' ? `hsl(${hue} 45% 35%)` : `hsl(${hue} 60% 72%)`;
  const style: React.CSSProperties = fill
    ? { width: '100%', aspectRatio: '1 / 1' }
    : { width: size ?? 40, height: size ?? 40, flex: 'none' };
  const fontSize = fill ? 'clamp(24px, 6vw, 64px)' : Math.max(11, (size ?? 40) * 0.38);
  return (
    <div aria-hidden style={{ ...style, background: bg, color: fg, borderRadius: round ? 999 : radius, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-head)', fontWeight: 700, fontSize, userSelect: 'none' }}>
      {label.replace(/^The /, '').replace(/^Sample (Artist |Album |Song |Playlist: ?)?/, '').charAt(0).toUpperCase()}
    </div>
  );
}

export function TrackCover({ track, size = 40, fill, radius }: { track: Track; size?: number; fill?: boolean; radius?: string }) {
  return <Cover hue={track.hue} label={track.title} size={size} fill={fill} radius={radius} />;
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
