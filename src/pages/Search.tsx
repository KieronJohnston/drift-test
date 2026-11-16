// Search: one box across the library (and Spotify/YouTube catalogues once connected).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { AddToPlaylist, Cover, EmptyState, TrackCover, TrackRow, formatMs } from '../components/ui';
import { MOODS, getRecentSearches, pickMoodSeed, pushRecentSearch, saveRecentSearches, searchLibrary, type Mood } from '../lib/search';
import type { Track } from '../types';
import { MOOD_TARGETS } from '../lib/smartflow';

type Filter = 'all' | 'songs' | 'artists' | 'albums' | 'playlists' | 'local';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'songs', label: 'Songs' }, { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' }, { id: 'playlists', label: 'Playlists' }, { id: 'local', label: 'Local files' },
];

function SongRight({ track }: { track: Track }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      <span className="muted" style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{formatMs(track.durationMs)}</span>
      <AddToPlaylist trackId={track.id} compact />
      <Link to={`/similar?seed=${encodeURIComponent(track.id)}`} className="link" style={{ fontSize: 12 }}>Find similar</Link>
    </div>
  );
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [filter, setFilter] = useState<Filter>('all');
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());
  const inputRef = useRef<HTMLInputElement>(null);

  const tracksMap = useDrift((s) => s.tracks);
  const playlists = useDrift((s) => s.playlists);
  const plays = useDrift((s) => s.plays);
  const playTrack = useDrift((s) => s.playTrack);
  const startMoodFlow = useDrift((s) => s.startMoodFlow);
  const playPlaylist = useDrift((s) => s.playPlaylist);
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

  const results = useMemo(() => (q.trim() ? searchLibrary(q, tracks, playlists) : null), [q, tracks, playlists]);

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
  const show = (f: Filter) => filter === 'all' || filter === f;

  return (
    <div className="page">
      <h1 className="sr-only">Search</h1>
      <div style={{ position: 'relative', maxWidth: 720 }}>
        <label htmlFor="search-box" className="sr-only">Search</label>
        <span style={{ position: 'absolute', left: 20, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', display: 'flex' }}><Icon name="search" /></span>
        <input
          id="search-box" ref={inputRef} type="search" className="input" value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && input.trim()) setRecent(pushRecentSearch(input)); }}
          placeholder="Search songs, artists, albums, playlists, your files…"
          style={{ minHeight: 56, fontSize: 16, padding: '0 52px 0 52px' }}
        />
        {input && (
          <button type="button" className="icon-btn sm" aria-label="Clear search" onClick={() => { setInput(''); setParams({}, { replace: true }); inputRef.current?.focus(); }}
            style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)' }}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        Searching your library, Spotify and YouTube
        <span className="faint"> · for now this searches your Drift library; Spotify and YouTube catalogue search turns on once those accounts are connected.</span>
      </div>

      {!results && (
        <>
          <section className="section" aria-label="Recent searches">
            <div className="section-head">
              <h2>Recent searches</h2>
              {recent.length > 0 && <button type="button" className="pill sm" onClick={() => { setRecent([]); saveRecentSearches([]); }}>Clear all</button>}
            </div>
            {recent.length ? (
              <div className="tabs">
                {recent.map((r) => (
                  <span key={r} className="pill sm" style={{ paddingRight: 4 }}>
                    <button type="button" onClick={() => setInput(r)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}>{r}</button>
                    <button type="button" className="icon-btn sm" aria-label={`Remove ${r} from recent searches`} onClick={() => removeRecent(r)} style={{ width: 24, height: 24 }}>
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : <div className="muted" style={{ fontSize: 13 }}>Your searches will show up here.</div>}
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

      {results && (
        <>
          <div className="tabs" role="tablist" aria-label="Result type" style={{ marginTop: 24, paddingBottom: 20, borderBottom: '1px solid var(--hairline)' }}>
            {FILTERS.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={`pill sm ${filter === f.id ? 'active' : ''}`} onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>

          {!results.top && (
            <EmptyState title={`No results for “${q}”`} body="Try a different spelling, or search by artist or album." />
          )}

          {results.top && filter === 'all' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, padding: '28px 0', borderBottom: '1px solid var(--hairline)' }}>
              <section aria-label="Top result" style={{ flex: '1 1 240px', maxWidth: 320 }}>
                <h2 style={{ marginBottom: 16 }}>Top result</h2>
                <TopResult top={results.top} onArtist={(name) => { setInput(name); setFilter('songs'); }} playTrack={playTrack} playPlaylist={playPlaylist} />
              </section>
              <section aria-label="Songs" style={{ flex: '2 1 360px', minWidth: 0 }}>
                <div className="section-head"><h2>Songs</h2>{results.songs.length > 5 && <button type="button" className="link" style={{ border: 'none', background: 'none', cursor: 'pointer' }} onClick={() => setFilter('songs')}>See all</button>}</div>
                {results.songs.slice(0, 5).map(({ track }) => <TrackRow key={track.id} track={track} right={<SongRight track={track} />} />)}
                {!results.songs.length && <div className="muted" style={{ fontSize: 13 }}>No songs match.</div>}
              </section>
            </div>
          )}

          {filter === 'songs' && (
            <section className="section" aria-label="Songs">
              <div className="section-head"><h2>Songs</h2><span className="muted" style={{ fontSize: 12 }}>{results.songs.length} found</span></div>
              {results.songs.map(({ track }) => <TrackRow key={track.id} track={track} right={<SongRight track={track} />} />)}
              {!results.songs.length && <div className="muted" style={{ fontSize: 13 }}>No songs match.</div>}
            </section>
          )}

          {show('artists') && results.artists.length > 0 && (
            <section className="section" aria-label="Artists">
              <div className="section-head"><h2>Artists</h2></div>
              <div className="grid-tiles">
                {(filter === 'all' ? results.artists.slice(0, 6) : results.artists).map((a) => (
                  <button key={a.name} type="button" onClick={() => { setInput(a.name); setFilter('songs'); }} aria-label={`Show songs by ${a.name}`}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
                    <div style={{ width: '100%', maxWidth: 140 }}><Cover hue={a.hue} label={a.name} fill radius="999px" /></div>
                    <div className="truncate" style={{ fontWeight: 600, maxWidth: '100%' }}>{a.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>Artist · {a.tracks.length} songs</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {show('albums') && results.albums.length > 0 && (
            <section className="section" aria-label="Albums">
              <div className="section-head"><h2>Albums</h2></div>
              <div className="grid-tiles">
                {(filter === 'all' ? results.albums.slice(0, 6) : results.albums).map((a) => (
                  <button key={`${a.name}-${a.artist}`} type="button" onClick={() => { const [first, ...rest] = a.tracks; playTrack(first.id, { queue: rest.map((t) => ({ trackId: t.id, reason: `from ${a.name}`, from: 'manual' as const })) }); }}
                    aria-label={`Play album ${a.name}`}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                    <Cover hue={a.hue} label={a.name} fill radius="var(--radius-card)" />
                    <div className="truncate" style={{ fontWeight: 600 }}>{a.name}</div>
                    <div className="truncate muted" style={{ fontSize: 12 }}>{a.artist} · {a.tracks.length} songs</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {show('playlists') && results.playlists.length > 0 && (
            <section className="section" aria-label="Playlists">
              <div className="section-head"><h2>Playlists</h2></div>
              <div className="grid-tiles">
                {results.playlists.map(({ playlist: p }) => (
                  <button key={p.id} type="button" onClick={() => playPlaylist(p.id)} aria-label={`Play playlist ${p.name}`} disabled={!p.trackIds.length}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                    <Cover hue={p.hue} label={p.name} fill radius="var(--radius-card)" />
                    <div className="truncate" style={{ fontWeight: 600 }}>{p.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{p.origin === 'spotify' ? 'From Spotify' : 'Yours'} · {p.trackIds.length} songs</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {show('local') && (filter === 'local' || results.local.length > 0) && (
            <section className="section" aria-label="Local files">
              <div className="section-head"><h2>Local files</h2><span className="muted" style={{ fontSize: 12 }}>Plays from your device</span></div>
              {results.local.map((t) => <TrackRow key={t.id} track={t} right={<SongRight track={t} />} />)}
              {!results.local.length && <div className="muted" style={{ fontSize: 13 }}>No local files match. <Link to="/import" className="link">Add music files</Link></div>}
            </section>
          )}

          {filter !== 'all' && filter !== 'songs' && filter !== 'local' && (
            (filter === 'artists' && !results.artists.length) || (filter === 'albums' && !results.albums.length) || (filter === 'playlists' && !results.playlists.length)
          ) && <EmptyState title="Nothing in this category" body={`No ${filter} match “${q}”.`} />}
        </>
      )}
    </div>
  );
}

function TopResult({ top, onArtist, playTrack, playPlaylist }: {
  top: NonNullable<ReturnType<typeof searchLibrary>['top']>;
  onArtist: (name: string) => void;
  playTrack: (id: string, opts?: { queue?: { trackId: string; reason: string; from: 'manual' }[] }) => void;
  playPlaylist: (id: string) => void;
}) {
  if (top.kind === 'song') {
    const t = top.track;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ maxWidth: 200 }}><TrackCover track={t} fill radius="var(--radius-art)" /></div>
        <div>
          <div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{t.title}</div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Song · {t.artist}</div>
        </div>
        <div className="row"><button type="button" className="pill primary" onClick={() => playTrack(t.id)}><Icon name="play" size={14} /> Play</button>
          <Link to={`/similar?seed=${encodeURIComponent(t.id)}`} className="pill">Find similar</Link></div>
      </div>
    );
  }
  if (top.kind === 'artist' || top.kind === 'album') {
    const g = top.group;
    const isArtist = top.kind === 'artist';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ maxWidth: 200 }}><Cover hue={g.hue} label={g.name} fill radius={isArtist ? '999px' : 'var(--radius-art)'} /></div>
        <div>
          <div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{g.name}</div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{isArtist ? 'Artist' : `Album · ${top.group.artist}`} · {g.tracks.length} songs</div>
        </div>
        <div className="row">
          <button type="button" className="pill primary" onClick={() => { const [first, ...rest] = g.tracks; playTrack(first.id, { queue: rest.map((t) => ({ trackId: t.id, reason: `from ${g.name}`, from: 'manual' })) }); }}><Icon name="play" size={14} /> Play</button>
          {isArtist && <button type="button" className="pill" onClick={() => onArtist(g.name)}>All songs</button>}
        </div>
      </div>
    );
  }
  const p = top.playlist;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ maxWidth: 200 }}><Cover hue={p.hue} label={p.name} fill radius="var(--radius-art)" /></div>
      <div>
        <div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{p.name}</div>
        <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Playlist · {p.origin === 'spotify' ? 'From Spotify' : 'Yours'} · {p.trackIds.length} songs</div>
      </div>
      <div className="row"><button type="button" className="pill primary" disabled={!p.trackIds.length} onClick={() => playPlaylist(p.id)}><Icon name="play" size={14} /> Play</button></div>
    </div>
  );
}
