// Song row for catalogue songs (Search, artist and album pages). The song only joins the library when the
// user plays, queues or saves it.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Icon } from './Icon';
import { SourceBadge, TrackCover, formatMs } from './ui';
import { promptText, toast } from './Dialog';
import { ensureInStore } from '../lib/catalog';
import type { Track } from '../types';

export function CatalogRow({ track, index, subtitle, onPlay, queueReason = 'from Search' }: {
  track: Track; index?: number;
  /** Replaces the default 'Artist · Album' line. */
  subtitle?: string;
  /** Override what Play does (e.g. play the whole album from this song). */
  onPlay?: (track: Track) => void;
  queueReason?: string;
}) {
  const playTrack = useDrift((s) => s.playTrack);
  const enqueue = useDrift((s) => s.enqueue);
  const currentId = useDrift((s) => s.currentId);
  const playing = currentId === track.id;
  const play = () => { if (onPlay) onPlay(track); else playTrack(ensureInStore(track)); };
  return (
    <div className="list-row">
      {index != null && <span style={{ width: 24, fontFamily: 'var(--font-head)', fontSize: 13, color: 'var(--text-muted)', flex: 'none' }}>{index}</span>}
      <button type="button" onClick={play} aria-label={`Play ${track.title}`}
        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }}>
        <TrackCover track={track} />
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="truncate" style={{ fontWeight: 600, color: playing ? 'var(--accent)' : 'var(--text)' }}>{track.title}</span>
            {track.explicit && <span className="faint" style={{ fontSize: 10, border: '1px solid var(--border-strong)', borderRadius: 3, padding: '0 4px' }}>E</span>}
            <SourceBadge source={track.sources[0]} />
          </div>
          <div className="truncate muted" style={{ fontSize: 12, marginTop: 2 }}>{subtitle ?? `${track.artist}${track.album ? ` · ${track.album}` : ''}`}</div>
        </div>
      </button>
      {track.sources[0] === 'spotify' && <span className="muted" style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{formatMs(track.durationMs)}</span>}
      <button type="button" className="icon-btn outline sm" aria-label={`Play ${track.title}`} title="Play" onClick={play}><Icon name="play" size={12} /></button>
      <button type="button" className="icon-btn outline sm" aria-label={`Add ${track.title} to queue`} title="Add to queue"
        onClick={() => { enqueue(ensureInStore(track), queueReason); toast(`Queued “${track.title}”`); }}><Icon name="plus" size={14} /></button>
      <CatalogAddToPlaylist track={track} />
      <Link to={`/similar?seed=${encodeURIComponent(track.id)}`} onClick={() => ensureInStore(track)} className="link" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>Find similar</Link>
    </div>
  );
}

/** Playlist menu for catalogue songs: puts the song into the store first, then adds it, then confirms. */
export function CatalogAddToPlaylist({ track }: { track: Track }) {
  const playlists = useDrift((s) => s.playlists);
  const addToPlaylist = useDrift((s) => s.addToPlaylist);
  const createPlaylist = useDrift((s) => s.createPlaylist);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inAny = playlists.some((p) => p.trackIds.includes(track.id));
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const add = (playlistId: string, name: string) => {
    addToPlaylist(playlistId, ensureInStore(track));
    toast(`Added “${track.title}” to ${name}`);
    setOpen(false);
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className={`pill sm ${inAny ? 'active' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name={inAny ? 'check' : 'plus'} size={14} /> {inAny ? 'Added' : 'Playlist'}
      </button>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, minWidth: 220, maxHeight: 320, overflowY: 'auto', background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 12, padding: 6, boxShadow: '0 12px 32px rgba(0,0,0,0.35)' }}>
          <div className="eyebrow" style={{ padding: '6px 10px' }}>Add to playlist</div>
          {playlists.map((p) => {
            const has = p.trackIds.includes(track.id);
            return (
              <button key={p.id} role="menuitem" type="button" disabled={has} onClick={() => add(p.id, p.name)}
                style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 8, padding: '8px 10px', border: 'none', background: 'transparent', borderRadius: 8, cursor: has ? 'default' : 'pointer', textAlign: 'left', color: has ? 'var(--text-muted)' : 'var(--text)', fontSize: 13 }}>
                <span className="truncate" style={{ flex: 1 }}>{p.name}</span>{has && <Icon name="check" size={14} />}
              </button>
            );
          })}
          <button role="menuitem" type="button"
            onClick={async () => {
              setOpen(false);
              const name = await promptText({ title: 'New playlist', label: 'Playlist name', placeholder: 'My new playlist' });
              if (name) { const id = createPlaylist(name); add(id, name); }
            }}
            style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 8, padding: '8px 10px', border: 'none', borderTop: '1px solid var(--hairline)', background: 'transparent', cursor: 'pointer', color: 'var(--accent)', fontSize: 13, marginTop: 4 }}>
            <Icon name="plus" size={14} /> New playlist
          </button>
        </div>
      )}
    </div>
  );
}
