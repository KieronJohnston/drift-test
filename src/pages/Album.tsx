// Album page: /album/:id (Spotify album id). Songs only join the library when played, queued or saved.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Cover, EmptyState, formatMs } from '../components/ui';
import { CatalogRow } from '../components/CatalogRow';
import { Icon } from '../components/Icon';
import { isConnected } from '../lib/spotify/auth';
import { getAlbum, SpotifyApiError, type SpAlbumFull } from '../lib/spotify/api';
import { pickImages, trackFromSpotify } from '../lib/spotify/sync';
import { ensureInStore } from '../lib/catalog';
import { hashHue } from '../lib/spotifyImport';
import type { QueueItem, Track } from '../types';

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export default function AlbumPage() {
  const { id } = useParams();
  const playTrack = useDrift((s) => s.playTrack);
  const [album, setAlbum] = useState<SpAlbumFull | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const connected = isConnected();

  useEffect(() => {
    if (!id || !connected) return;
    let alive = true;
    setStatus('loading'); setAlbum(null);
    getAlbum(id)
      .then((a) => { if (alive) { setAlbum(a); setStatus('ready'); } })
      .catch((e) => { if (alive) { setError(e instanceof SpotifyApiError || e instanceof Error ? e.message : String(e)); setStatus('error'); } });
    return () => { alive = false; };
  }, [id, connected]);

  // Album tracks don't carry album info, so attach it so covers and the "album" line work.
  const tracks: Track[] = useMemo(() => {
    if (!album) return [];
    return (album.tracks?.items ?? []).filter((t) => t && t.uri).map((t) => trackFromSpotify({
      ...t, is_local: false, type: 'track',
      album: { id: album.id, name: album.name, images: album.images, release_date: album.release_date },
    }));
  }, [album]);

  if (!connected) return <div className="page"><EmptyState title="Connect Spotify in Import & Connect to open albums" action={<Link to="/import" className="pill sm">Import &amp; Connect</Link>} /></div>;
  if (status === 'loading') return <div className="page"><div className="muted" role="status" style={{ fontSize: 13 }}>Loading album…</div></div>;
  if (status === 'error' || !album) return <div className="page"><EmptyState title="Couldn't load this album" body={error ?? undefined} action={<Link to="/search" className="pill sm">Back to Search</Link>} /></div>;

  const img = pickImages(album.images);
  const mainArtist = album.artists?.[0];
  const totalMs = tracks.reduce((n, t) => n + t.durationMs, 0);
  const year = album.release_date?.slice(0, 4);

  const playFrom = (start: Track | null, shuffle = false) => {
    if (!tracks.length) return;
    tracks.forEach(ensureInStore);
    let order = tracks;
    if (shuffle) order = shuffled(tracks);
    else if (start) order = tracks.slice(tracks.findIndex((t) => t.id === start.id));
    const [first, ...rest] = order;
    const queue: QueueItem[] = rest.map((t) => ({ trackId: t.id, reason: `from ${album.name}`, from: 'manual' }));
    playTrack(first.id, { queue, reason: `Playing ${album.name}` });
  };

  return (
    <div className="page">
      <div className="row" style={{ gap: 28, paddingBottom: 28, borderBottom: '1px solid var(--hairline)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ width: 220, flex: 'none' }}><Cover hue={hashHue(`${album.name}|${mainArtist?.name ?? ''}`)} label={album.name} src={img.large ?? img.small} fill radius="var(--radius-art)" /></div>
        <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span className="eyebrow">{album.album_type === 'single' ? 'Single' : album.album_type === 'compilation' ? 'Compilation' : 'Album'}</span>
          <h1 style={{ fontSize: 'clamp(26px, 3.6vw, 40px)' }}>{album.name}</h1>
          <div className="muted" style={{ fontSize: 13 }}>
            {(album.artists ?? []).map((a, i) => (
              <span key={a.id ?? a.name}>{i > 0 && ', '}{a.id ? <Link to={`/artist/${a.id}`} className="link" style={{ fontSize: 13 }}>{a.name}</Link> : a.name}</span>
            ))}
            {year && ` · ${year}`} · {tracks.length} song{tracks.length === 1 ? '' : 's'} · {formatMs(totalMs)}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <button type="button" className="pill primary" onClick={() => playFrom(null)}><Icon name="play" size={14} /> Play</button>
            <button type="button" className="pill" onClick={() => playFrom(null, true)}><Icon name="shuffle" size={14} /> Shuffle</button>
          </div>
        </div>
      </div>
      <section className="section" aria-label="Songs">
        {tracks.map((t, i) => (
          <CatalogRow key={t.id} track={t} index={i + 1} subtitle={t.artist} onPlay={(tr) => playFrom(tr)} queueReason={`from ${album.name}`} />
        ))}
      </section>
    </div>
  );
}
