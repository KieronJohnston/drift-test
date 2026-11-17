// Search: the whole catalogue (Spotify, plus YouTube when a key is set), not the user's library.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { Cover, EmptyState, SourceBadge, TrackCover, artistArt, formatMs } from '../components/ui';
import { MOODS, getRecentSearches, pickMoodSeed, pushRecentSearch, saveRecentSearches, topArtistsFromPlays, topGenresFromPlays, type Mood } from '../lib/search';
import { promptText, toast } from '../components/Dialog';
import { ensureInStore, useCatalogSearch } from '../lib/catalog';
import { hasApiKey } from '../lib/youtube/match';
import type { Track } from '../types';
import { MOOD_TARGETS } from '../lib/smartflow';

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [dropOpen, setDropOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const tracksMap = useDrift((s) => s.tracks);
  const plays = useDrift((s) => s.plays);
  const playTrack = useDrift((s) => s.playTrack);
  const startMoodFlow = useDrift((s) => s.startMoodFlow);
  const tracks = useMemo(() => Object.values(tracksMap), [tracksMap]);

  // Keep the URL in sync while typing (debounced), and remember the search.
  useEffect(() => { setInput(q); }, [q]);
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (input !== q) setParams(input ? { q: input } : {}, { replace: true });
    }, 200);
    return () => window.clearTimeout(id);
  }, [input, q, setParams]);
  useEffect(() => {
    if (!q.trim()) return;
    const id = window.setTimeout(() => setRecent(pushRecentSearch(q)), 1200);
    return () => window.clearTimeout(id);
  }, [q]);
  useEffect(() => { inputRef.current?.focus(); }, []);


  const playMood = (m: Mood) => {
    let pool = tracks;
    if (m.name === 'Throwback') {
      const now = Date.now();
      const last = new Map<string, number>();
      for (const p of plays) if (p.trackId) last.set(p.trackId, Math.max(last.get(p.trackId) ?? 0, Date.parse(p.ts)));
      const old = tracks.filter((t) => { const l = last.get(t.id); return l != null && now - l > 90 * 86400000; });
      if (old.length) pool = old;
    }
    if (MOOD_TARGETS[m.name] && startMoodFlow(m.name)) return;
    const seed = pickMoodSeed(m, pool);
    if (seed) playTrack(seed.id);
  };

  const removeRecent = (r: string) => { const list = recent.filter((x) => x !== r); setRecent(list); saveRecentSearches(list); };

  // Recent-searches dropdown: shows on focus; filters while typing.
  const suggestions = useMemo(() => {
    const t = input.trim().toLowerCase();
    return (t ? recent.filter((r) => (r.toLowerCase().includes(t) || describeQuery(r).label.toLowerCase().includes(t)) && r.toLowerCase() !== t) : recent).slice(0, 8);
  }, [recent, input]);
  const showDrop = dropOpen && suggestions.length > 0;
  useEffect(() => { setActive(-1); }, [input, dropOpen]);
  useEffect(() => {
    if (!dropOpen) return;
    const close = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setDropOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [dropOpen]);
  const runSearch = (v: string) => {
    setInput(v);
    setParams(v ? { q: v } : {}, { replace: true });
    if (v.trim()) setRecent(pushRecentSearch(v));
    setDropOpen(false);
  };
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length) { e.preventDefault(); setDropOpen(true); setActive((a) => (a + 1) % suggestions.length); }
    else if (e.key === 'ArrowUp' && suggestions.length) { e.preventDefault(); setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1)); }
    else if (e.key === 'Escape') { setDropOpen(false); }
    else if (e.key === 'Enter') {
      if (showDrop && active >= 0) { e.preventDefault(); runSearch(suggestions[active]); }
      else if (input.trim()) { setRecent(pushRecentSearch(input)); setDropOpen(false); }
    }
  };

  const topArtists = useMemo(() => topArtistsFromPlays(plays, 8), [plays]);
  const topGenres = useMemo(() => topGenresFromPlays(plays, tracksMap, 12), [plays, tracksMap]);
  const artistHue = (name: string) => { let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return h % 360; };

  return (
    <div className="page">
      <h1 className="sr-only">Search</h1>
      <div ref={boxRef} style={{ position: 'relative', maxWidth: 720 }}>
        <label htmlFor="search-box" className="sr-only">Search</label>
        <span style={{ position: 'absolute', left: 20, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', display: 'flex' }}><Icon name="search" /></span>
        <input
          id="search-box" ref={inputRef} type="search" className="input" value={input}
          onChange={(e) => { setInput(e.target.value); setDropOpen(true); }}
          onFocus={() => setDropOpen(true)}
          onKeyDown={onSearchKey}
          role="combobox" aria-expanded={showDrop} aria-controls="recent-searches" aria-autocomplete="list"
          aria-activedescendant={showDrop && active >= 0 ? `recent-${active}` : undefined}
          placeholder="Search any song, artist or album…"
          style={{ minHeight: 56, fontSize: 16, padding: '0 52px 0 52px' }}
        />
        {input && (
          <button type="button" className="icon-btn sm" aria-label="Clear search" onClick={() => { setInput(''); setParams({}, { replace: true }); inputRef.current?.focus(); }}
            style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)' }}>
            <Icon name="close" size={16} />
          </button>
        )}
        {showDrop && (
          <div style={{ position: 'absolute', left: 0, right: 0, top: 'calc(100% + 6px)', zIndex: 40, background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 18, padding: 6, boxShadow: '0 16px 40px rgba(0,0,0,0.35)' }}>
            <div className="row" style={{ justifyContent: 'space-between', padding: '6px 12px 4px' }}>
              <span className="eyebrow">Recent searches</span>
              <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => { setRecent([]); saveRecentSearches([]); }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Clear all</button>
            </div>
            <ul id="recent-searches" role="listbox" aria-label="Recent searches" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {suggestions.map((r, i) => (
                <li key={r} id={`recent-${i}`} role="option" aria-selected={i === active}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, borderRadius: 12, background: i === active ? 'var(--accent-soft)' : 'transparent' }}
                  onMouseEnter={() => setActive(i)}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => runSearch(r)} tabIndex={-1}
                    style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, border: 'none', background: 'transparent', cursor: 'pointer', padding: '10px 12px', textAlign: 'left', fontSize: 14, minWidth: 0 }}>
                    <span className="muted" style={{ display: 'flex' }}><Icon name={describeQuery(r).icon} size={14} /></span>
                    <span className="truncate">{describeQuery(r).label}</span>
                    {describeQuery(r).kind && <span className="faint" style={{ fontSize: 11, flex: 'none' }}>{describeQuery(r).kind}</span>}
                  </button>
                  <button type="button" className="icon-btn sm" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => removeRecent(r)}
                    aria-label={`Remove ${describeQuery(r).label} from recent searches`} style={{ width: 28, height: 28, marginRight: 6 }}>
                    <Icon name="close" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        Searching every song on Spotify{hasApiKey() ? ' and YouTube' : ''}
      </div>

      {!q.trim() && (
        <>
          <section className="section" aria-label="Artists you play most">
            <div className="section-head">
              <h2>Artists you play most</h2>
              <span className="muted" style={{ fontSize: 12 }}>Tap one to search their songs</span>
            </div>
            {topArtists.length ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 20 }}>
                {topArtists.map((a) => (
                  <button key={a.name} type="button" onClick={() => runSearch(`artist:"${a.name}"`)} aria-label={`Search songs by ${a.name}`}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <Cover hue={artistHue(a.name)} label={a.name} src={artistArt(a.name, tracks, plays)} fill round />
                    <div style={{ width: '100%', textAlign: 'center', minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{a.name}</div>
                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{a.plays.toLocaleString()} plays</div>
                    </div>
                  </button>
                ))}
              </div>
            ) : <div className="muted" style={{ fontSize: 13 }}>Listen for a while and the artists you play most will show up here.</div>}
          </section>

          <section className="section" aria-label="Your top genres">
            <div className="section-head">
              <h2>Your top genres</h2>
              <span className="muted" style={{ fontSize: 12 }}>From what you listen to</span>
            </div>
            {topGenres.length ? (
              <div className="tabs" style={{ gap: 8 }}>
                {topGenres.map((g) => (
                  <button key={g} type="button" className="pill" onClick={() => runSearch(`genre:"${g}"`)} style={{ textTransform: 'capitalize' }}>{g}</button>
                ))}
              </div>
            ) : <div className="muted" style={{ fontSize: 13 }}>Your top genres appear once songs have been analysed (Import &amp; Connect › Song analysis) and you've listened a bit.</div>}
          </section>

          <section className="section" aria-label="Browse by mood">
            <div className="section-head">
              <h2>Browse by mood</h2>
              <span className="muted" style={{ fontSize: 12 }}>Each one starts a Smart Flow</span>
            </div>
            {tracks.length === 0 ? (
              <EmptyState title="Nothing to play yet" body="Add music on Import & Connect, or load the sample library there, and moods will start a Smart Flow." action={<Link to="/import" className="pill sm">Import & Connect</Link>} />
            ) : (
              <div className="grid-tiles">
                {MOODS.map((m) => (
                  <button key={m.name} type="button" onClick={() => playMood(m)} aria-label={`Start a ${m.name} Smart Flow`}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ position: 'relative', width: '100%' }}>
                      <Cover hue={m.hue} label={m.name} fill radius="24px" />
                      <span style={{ position: 'absolute', right: 12, bottom: 12, width: 40, height: 40, borderRadius: 999, background: 'var(--accent)', color: 'var(--accent-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="play" size={16} />
                      </span>
                    </div>
                    <div>
                      <div style={{ fontWeight: 600 }}>{m.name}</div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{m.note}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {q.trim() && (
        <CatalogResults q={q} setQuery={(v) => { setInput(v); setParams({ q: v }, { replace: true }); }} />
      )}
    </div>
  );
}

/* ---------------- catalogue results ---------------- */

function CatalogResults({ q, setQuery }: { q: string; setQuery: (v: string) => void }) {
  const r = useCatalogSearch(q);
  if (r.status === 'not-connected') {
    return (
      <div style={{ marginTop: 24 }}>
        <EmptyState title="Connect Spotify in Import & Connect to search every song"
          body="Search looks through the whole Spotify catalogue, so it needs your Spotify account connected."
          action={<Link to="/import" className="pill sm">Import & Connect</Link>} />
        {r.youtube.length > 0 && <YouTubeSection tracks={r.youtube} />}
      </div>
    );
  }
  if (r.status === 'loading' || r.status === 'idle') return <div className="muted" role="status" style={{ marginTop: 28, fontSize: 13 }}>Searching…</div>;
  if (r.status === 'error') return <div style={{ marginTop: 24 }}><EmptyState title="Search didn't work" body={r.error ?? 'Try again in a moment.'} /></div>;
  if (!r.tracks.length && !r.artists.length && !r.albums.length && !r.youtube.length) {
    return <div style={{ marginTop: 24 }}><EmptyState title={`No results for “${q}”`} body="Try a different spelling, or search by artist or album." /></div>;
  }
  return (
    <>
      {r.tracks.length > 0 && (
        <section className="section" aria-label="Songs">
          <div className="section-head"><h2>Songs</h2><span className="muted" style={{ fontSize: 12 }}>From Spotify</span></div>
          {r.tracks.map((t) => <CatalogRow key={t.id} track={t} />)}
          {r.error && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{r.error}</div>}
          {r.hasMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
              <button type="button" className="pill" onClick={r.loadMore} disabled={r.loadingMore}>{r.loadingMore ? 'Loading…' : 'Show more'}</button>
            </div>
          )}
        </section>
      )}

      {r.artists.length > 0 && (
        <section className="section" aria-label="Artists">
          <div className="section-head"><h2>Artists</h2></div>
          <div className="grid-tiles">
            {r.artists.slice(0, 6).map((a) => (
              <button key={a.id} type="button" onClick={() => setQuery(`artist:"${a.name}"`)} aria-label={`Show songs by ${a.name}`}
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
                <div style={{ width: '100%', maxWidth: 140 }}><Cover hue={a.hue} label={a.name} src={a.image} fill radius="999px" /></div>
                <div className="truncate" style={{ fontWeight: 600, maxWidth: '100%' }}>{a.name}</div>
                <div className="muted" style={{ fontSize: 12 }}>Artist</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {r.albums.length > 0 && (
        <section className="section" aria-label="Albums">
          <div className="section-head"><h2>Albums</h2></div>
          <div className="grid-tiles">
            {r.albums.slice(0, 6).map((a) => (
              <button key={a.id} type="button" onClick={() => setQuery(`album:"${a.name}"${a.artist ? ` artist:"${a.artist}"` : ''}`)} aria-label={`Show songs from ${a.name}`}
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                <Cover hue={a.hue} label={a.name} src={a.image} fill radius="var(--radius-card)" />
                <div className="truncate" style={{ fontWeight: 600 }}>{a.name}</div>
                <div className="truncate muted" style={{ fontSize: 12 }}>{a.artist}{a.year ? ` · ${a.year}` : ''}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {r.youtube.length > 0 && <YouTubeSection tracks={r.youtube} />}
    </>
  );
}

function YouTubeSection({ tracks }: { tracks: Track[] }) {
  return (
    <section className="section" aria-label="From YouTube">
      <div className="section-head"><h2>From YouTube</h2><span className="muted" style={{ fontSize: 12 }}>For songs that aren't on Spotify</span></div>
      {tracks.map((t) => <CatalogRow key={t.id} track={t} />)}
    </section>
  );
}

function CatalogRow({ track }: { track: Track }) {
  const playTrack = useDrift((s) => s.playTrack);
  const enqueue = useDrift((s) => s.enqueue);
  const currentId = useDrift((s) => s.currentId);
  const playing = currentId === track.id;
  return (
    <div className="list-row">
      <button type="button" onClick={() => playTrack(ensureInStore(track))} aria-label={`Play ${track.title}`}
        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }}>
        <TrackCover track={track} />
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="truncate" style={{ fontWeight: 600, color: playing ? 'var(--accent)' : 'var(--text)' }}>{track.title}</span>
            {track.explicit && <span className="faint" style={{ fontSize: 10, border: '1px solid var(--border-strong)', borderRadius: 3, padding: '0 4px' }}>E</span>}
            <SourceBadge source={track.sources[0]} />
          </div>
          <div className="truncate muted" style={{ fontSize: 12, marginTop: 2 }}>{track.artist}{track.album ? ` · ${track.album}` : ''}</div>
        </div>
      </button>
      {track.sources[0] === 'spotify' && <span className="muted" style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{formatMs(track.durationMs)}</span>}
      <button type="button" className="icon-btn outline sm" aria-label={`Play ${track.title}`} title="Play" onClick={() => playTrack(ensureInStore(track))}><Icon name="play" size={12} /></button>
      <button type="button" className="icon-btn outline sm" aria-label={`Add ${track.title} to queue`} title="Add to queue"
        onClick={() => { enqueue(ensureInStore(track), 'from Search'); toast(`Queued “${track.title}”`); }}><Icon name="plus" size={14} /></button>
      <CatalogAddToPlaylist track={track} />
      <Link to={`/similar?seed=${encodeURIComponent(track.id)}`} onClick={() => ensureInStore(track)} className="link" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>Find similar</Link>
    </div>
  );
}

/** Playlist menu for catalogue songs: puts the song into the store first, then adds it, then confirms. */
function CatalogAddToPlaylist({ track }: { track: Track }) {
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

/** Turn a saved query like artist:"Kendrick Lamar" into something readable for the recent-searches list. */
function describeQuery(q: string): { label: string; kind: string | null; icon: string } {
  const field = (name: string) => q.match(new RegExp(`${name}:"([^"]+)"`, 'i'))?.[1];
  const album = field('album'), artist = field('artist'), genre = field('genre');
  if (album) return { label: artist ? `${album} · ${artist}` : album, kind: 'Album', icon: 'music' };
  if (artist) return { label: artist, kind: 'Artist', icon: 'user' };
  if (genre) return { label: genre.charAt(0).toUpperCase() + genre.slice(1), kind: 'Genre', icon: 'similar' };
  return { label: q, kind: null, icon: 'search' };
}
