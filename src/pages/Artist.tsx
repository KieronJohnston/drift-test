// Artist page: /artist/:id (Spotify artist id) or /artist?name=… (looked up by name, then the URL switches to the id).
// Spotify no longer gives development-mode apps an artist's top tracks, so "Songs" comes from catalogue
// search filtered to this artist, alongside the songs you play most by them from your own history.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Cover, EmptyState, artistArt } from '../components/ui';
import { CatalogRow } from '../components/CatalogRow';
import { Icon } from '../components/Icon';
import { toast } from '../components/Dialog';
import { isConnected } from '../lib/spotify/auth';
import { getArtist, getArtistAlbums, searchArtistByName, searchTracksPage, SpotifyApiError, type SpArtist, type SpSimpleAlbum } from '../lib/spotify/api';
import { pickImages, trackFromSpotify } from '../lib/spotify/sync';
import { ensureInStore } from '../lib/catalog';
import { hashHue } from '../lib/spotifyImport';
import type { QueueItem, Track } from '../types';

const errText = (e: unknown) => (e instanceof SpotifyApiError || e instanceof Error ? e.message : String(e));

export default function ArtistPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nameParam = params.get('name') ?? '';
  const navigate = useNavigate();
  const connected = isConnected();

  const [artist, setArtist] = useState<SpArtist | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'not-found'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Resolve ?name= to a Spotify id, or load the artist by id.
  useEffect(() => {
    let alive = true;
    setArtist(null); setError(null);
    if (!connected) { setStatus('ready'); return; }
    setStatus('loading');
    (async () => {
      try {
        if (!id && nameParam) {
          const found = await searchArtistByName(nameParam);
          if (!alive) return;
          if (!found) { setStatus('not-found'); return; }
          navigate(`/artist/${found.id}`, { replace: true });
          return;
        }
        if (id) {
          const a = await getArtist(id);
          if (!alive) return;
          setArtist(a); setStatus('ready');
        }
      } catch (e) {
        if (!alive) return;
        // Spotify answers 400/404 for an id that doesn't exist.
        if (e instanceof SpotifyApiError && (e.status === 404 || e.status === 400)) { setStatus('not-found'); return; }
        setError(errText(e)); setStatus('error');
      }
    })();
    return () => { alive = false; };
  }, [id, nameParam, connected, navigate, attempt]);

  const name = artist?.name ?? nameParam;

  if (!id && !nameParam) return <div className="page"><EmptyState title="No artist chosen" action={<Link to="/search" className="pill sm">Search</Link>} /></div>;
  if (status === 'loading') return <div className="page"><div className="muted" role="status" style={{ fontSize: 13 }}>Loading artist…</div></div>;
  if (status === 'not-found' && !nameParam) return <div className="page"><EmptyState title="Artist not found" body="Spotify doesn't have an artist at this link. It may be mistyped, or the artist was removed." action={<Link to="/search" className="pill sm">Search for an artist</Link>} /></div>;
  // Opened by Spotify id but there's no artist to show: say why instead of an empty header.
  if (!name) {
    if (!connected) return <div className="page"><EmptyState title="Connect Spotify to see this artist" body="This link points to an artist on Spotify. Connect Spotify in Import & Connect to open it." action={<Link to="/import" className="pill sm">Import &amp; Connect</Link>} /></div>;
    return (
      <div className="page"><EmptyState title="Couldn't load this artist" body={error ?? 'Spotify did not respond.'}
        action={<div className="row" style={{ gap: 8 }}><button type="button" className="pill sm primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button><Link to="/search" className="pill sm">Back to Search</Link></div>} /></div>
    );
  }
  if (status === 'not-found') return <div className="page"><EmptyState title={`Couldn't find “${nameParam}” on Spotify`} body="You can still see their songs in your library." action={<Link to={`/library?tab=artists&id=${encodeURIComponent(nameParam)}`} className="pill sm">Open in Your Library</Link>} /></div>;

  return (
    <div className="page">
      <Header artist={artist} name={name} />
      {!connected && (
        <div className="section">
          <EmptyState title="Connect Spotify in Import & Connect to see all their songs and albums"
            body="Below are the songs by this artist that are already in your library." action={<Link to="/import" className="pill sm">Import &amp; Connect</Link>} />
        </div>
      )}
      {status === 'error' && <div className="section" style={{ color: 'var(--danger)', fontSize: 13 }}>Spotify didn't load this artist: {error}</div>}
      <YouPlayMost name={name} />
      {connected && artist && <ArtistSongs artist={artist} />}
      {connected && artist && <ArtistAlbums artist={artist} />}
    </div>
  );
}

/* ---------------- header ---------------- */

function Header({ artist, name }: { artist: SpArtist | null; name: string }) {
  const tracks = useDrift((s) => s.tracks);
  const plays = useDrift((s) => s.plays);
  const playTrack = useDrift((s) => s.playTrack);
  const lower = name.toLowerCase();
  const libSongs = useMemo(() => Object.values(tracks).filter((t) => t.artist.toLowerCase() === lower), [tracks, lower]);
  const playCount = useMemo(() => plays.filter((p) => (p.master_metadata_album_artist_name ?? '').toLowerCase() === lower).length, [plays, lower]);
  const img = pickImages(artist?.images).large ?? artistArt(name, tracks, plays);
  const [busy, setBusy] = useState(false);

  // Play: this artist's songs from Spotify (or your library if Spotify isn't connected); Smart Flow continues after.
  const playAll = async () => {
    setBusy(true);
    try {
      let list: Track[] = [];
      if (artist && isConnected()) {
        const page = await searchTracksPage(`artist:"${artist.name}"`, 0, 10);
        list = page.items.filter((t) => t.artists?.some((a) => a.id === artist.id)).map((t) => trackFromSpotify(t));
      }
      if (!list.length) list = libSongs;
      if (!list.length) { toast('No songs to play yet'); return; }
      list.forEach(ensureInStore);
      const [first, ...rest] = list;
      const queue: QueueItem[] = rest.map((t) => ({ trackId: t.id, reason: `by ${name}`, from: 'manual' }));
      playTrack(first.id, { queue, reason: `Playing ${name}` });
    } catch (e) {
      toast(`Couldn't play: ${errText(e)}`);
    } finally { setBusy(false); }
  };

  const findSimilar = libSongs[0]?.id;
  const genres = artist?.genres?.filter(Boolean).slice(0, 3) ?? [];

  return (
    <div className="row" style={{ gap: 28, paddingBottom: 28, borderBottom: '1px solid var(--hairline)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <div style={{ width: 180, flex: 'none' }}><Cover hue={hashHue(name)} label={name} src={img} fill round /></div>
      <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className="eyebrow">Artist</span>
        <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)' }}>{name}</h1>
        <div className="muted" style={{ fontSize: 13 }}>
          {genres.length > 0 && <span style={{ textTransform: 'capitalize' }}>{genres.join(' · ')} · </span>}
          In your library: {libSongs.length.toLocaleString()} song{libSongs.length === 1 ? '' : 's'} · {playCount.toLocaleString()} play{playCount === 1 ? '' : 's'}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <button type="button" className="pill primary" onClick={() => void playAll()} disabled={busy}><Icon name="play" size={14} /> {busy ? 'Loading…' : 'Play'}</button>
          {findSimilar && <Link to={`/similar?seed=${encodeURIComponent(findSimilar)}`} className="pill">Find similar</Link>}
          {libSongs.length > 0 && <Link to={`/library?tab=artists&id=${encodeURIComponent(libSongs[0].artist)}`} className="pill">In your library</Link>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- your most played ---------------- */

function YouPlayMost({ name }: { name: string }) {
  const tracks = useDrift((s) => s.tracks);
  const plays = useDrift((s) => s.plays);
  const lower = name.toLowerCase();
  const top = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of plays) {
      if ((p.master_metadata_album_artist_name ?? '').toLowerCase() !== lower) continue;
      const id = p.trackId ?? Object.values(tracks).find((t) => t.title === p.master_metadata_track_name && t.artist.toLowerCase() === lower)?.id;
      if (id && tracks[id]) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ t: tracks[id], n }));
  }, [plays, tracks, lower]);
  if (!top.length) return null;
  return (
    <section className="section" aria-label="You play most">
      <div className="section-head"><h2>You play most</h2><span className="muted" style={{ fontSize: 12 }}>From your listening history</span></div>
      {top.map(({ t, n }, i) => <CatalogRow key={t.id} track={t} index={i + 1} subtitle={`${t.album || t.artist} · ${n.toLocaleString()} play${n === 1 ? '' : 's'}`} queueReason={`by ${name}`} />)}
    </section>
  );
}

/* ---------------- songs (catalogue search filtered to this artist) ---------------- */

function ArtistSongs({ artist }: { artist: SpArtist }) {
  const [songs, setSongs] = useState<Track[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (from: number, replace: boolean) => {
    setLoading(true); setError(null);
    try {
      const page = await searchTracksPage(`artist:"${artist.name}"`, from, 10);
      const mine = page.items.filter((t) => t && t.uri && t.artists?.some((a) => a.id === artist.id)).map((t) => trackFromSpotify(t));
      setSongs((prev) => {
        const base = replace ? [] : prev;
        const seen = new Set(base.map((t) => t.id));
        return [...base, ...mine.filter((t) => !seen.has(t.id))];
      });
      setOffset(from + page.items.length);
      setHasMore(page.hasMore);
    } catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSongs([]); void load(0, true); }, [artist.id]);

  return (
    <section className="section" aria-label="Songs">
      <div className="section-head"><h2>Songs</h2><span className="muted" style={{ fontSize: 12 }}>From Spotify</span></div>
      {songs.map((t) => <CatalogRow key={t.id} track={t} subtitle={t.album} queueReason={`by ${artist.name}`} />)}
      {loading && <div className="muted" role="status" style={{ fontSize: 13, padding: '10px 0' }}>Loading songs…</div>}
      {!loading && !songs.length && !error && <div className="muted" style={{ fontSize: 13 }}>Spotify didn't return songs for this artist.</div>}
      {error && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{error}</div>}
      {hasMore && !loading && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
          <button type="button" className="pill" onClick={() => void load(offset, false)}>Show more</button>
        </div>
      )}
    </section>
  );
}

/* ---------------- albums & singles ---------------- */

function ArtistAlbums({ artist }: { artist: SpArtist }) {
  const [items, setItems] = useState<SpSimpleAlbum[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (from: number, replace: boolean) => {
    setLoading(true); setError(null);
    try {
      const page = await getArtistAlbums(artist.id, from);
      setItems((prev) => {
        const base = replace ? [] : prev;
        const seen = new Set(base.map((a) => a.id));
        return [...base, ...page.items.filter((a) => !seen.has(a.id))];
      });
      setOffset(from + page.items.length);
      setHasMore(page.hasMore);
    } catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setItems([]); void load(0, true); }, [artist.id]);

  const group = (a: SpSimpleAlbum) => (a.album_group ?? a.album_type ?? 'album');
  const albums = items.filter((a) => group(a) === 'album' || group(a) === 'compilation');
  const singles = items.filter((a) => group(a) === 'single');

  const grid = (list: SpSimpleAlbum[]) => (
    <div className="grid-tiles">
      {list.map((a) => {
        const img = pickImages(a.images);
        return (
          <Link key={a.id} to={`/album/${a.id}`} style={{ textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }} aria-label={`Open ${a.name}`}>
            <Cover hue={hashHue(`${a.name}|${artist.name}`)} label={a.name} src={img.small} fill radius="var(--radius-card)" />
            <div className="truncate" style={{ fontWeight: 600 }}>{a.name}</div>
            <div className="muted" style={{ fontSize: 12 }}>{a.release_date?.slice(0, 4) ?? ''}{a.total_tracks ? ` · ${a.total_tracks} song${a.total_tracks === 1 ? '' : 's'}` : ''}</div>
          </Link>
        );
      })}
    </div>
  );

  return (
    <>
      <section className="section" aria-label="Albums">
        <div className="section-head"><h2>Albums</h2></div>
        {albums.length ? grid(albums) : !loading && <div className="muted" style={{ fontSize: 13 }}>{error ? '' : 'No albums found yet.'}</div>}
      </section>
      <section className="section" aria-label="Singles and EPs">
        <div className="section-head"><h2>Singles &amp; EPs</h2></div>
        {singles.length ? grid(singles) : !loading && <div className="muted" style={{ fontSize: 13 }}>{error ? '' : 'No singles found yet.'}</div>}
        {loading && <div className="muted" role="status" style={{ fontSize: 13, paddingTop: 10 }}>Loading releases…</div>}
        {error && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>Couldn't load releases: {error}</div>}
        {hasMore && !loading && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
            <button type="button" className="pill" onClick={() => void load(offset, false)}>Show more releases</button>
          </div>
        )}
      </section>
    </>
  );
}
