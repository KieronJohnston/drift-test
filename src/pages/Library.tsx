// Your Library: two panes (list on the left, details on the right) with section tabs.
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import type { Playlist, Track } from '../types';
import { Icon } from '../components/Icon';
import { AddToPlaylist, Cover, EmptyState, PlaylistCover, SourceBadge, TrackCover, artistArt, formatMs, trackArt } from '../components/ui';
import { promptText } from '../components/Dialog';

type Tab = 'playlists' | 'artists' | 'albums' | 'songs' | 'local';
type Sort = 'recent' | 'az' | 'played';

const TABS: { id: Tab; label: string }[] = [
  { id: 'playlists', label: 'Playlists' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'songs', label: 'Songs' },
  { id: 'local', label: 'Local files' },
];

interface PlayAgg { plays: number; ms: number; skips: number }

function hueFor(text: string): number {
  const s = text;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.floor((((h >>> 0) * 0.6180339887) % 1) * 360);
}

function minutes(ms: number): string {
  return `${Math.round(ms / 60000).toLocaleString()} min`;
}

function totalDuration(ms: number): string {
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} hr ${mins % 60} min`;
}

/** First 4 distinct song covers in a playlist (for a 2×2 mosaic), or 1 if fewer. */
function playlistMosaic(p: Playlist, tracks: Record<string, Track>): string[] {
  const out: string[] = [];
  for (const id of p.trackIds) {
    const u = trackArt(tracks[id]);
    if (u && !out.includes(u)) out.push(u);
    if (out.length >= 4) break;
  }
  return out.length >= 4 ? out : out.slice(0, 1);
}

interface ListItem {
  id: string;
  title: string;
  subtitle: string;
  hue: number;
  round?: boolean;
  /** Cover art for the list row (playlists get a mosaic). */
  art?: string;
  mosaic?: string[];
  added: string;
  played: number;
  pinned?: boolean;
}

export default function LibraryPage() {
  const tracksMap = useDrift((s) => s.tracks);
  const playlists = useDrift((s) => s.playlists);
  const plays = useDrift((s) => s.plays);
  const createPlaylist = useDrift((s) => s.createPlaylist);
  const loadSample = useDrift((s) => s.loadSample);
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'playlists') as Tab;
  const selectedId = params.get('id');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');

  const tracks = useMemo(() => Object.values(tracksMap), [tracksMap]);

  // Play totals by track id (falls back to title|artist for imported history) and by artist.
  const { byTrack, byArtist } = useMemo(() => {
    const byKey = new Map<string, PlayAgg>();
    const byArtist = new Map<string, PlayAgg>();
    for (const p of plays) {
      const key = p.trackId ?? `${p.master_metadata_track_name}|${p.master_metadata_album_artist_name}`;
      const e = byKey.get(key) ?? { plays: 0, ms: 0, skips: 0 };
      e.plays++; e.ms += p.ms_played; if (p.skipped) e.skips++;
      byKey.set(key, e);
      const a = p.master_metadata_album_artist_name;
      if (a) {
        const ae = byArtist.get(a) ?? { plays: 0, ms: 0, skips: 0 };
        ae.plays++; ae.ms += p.ms_played; if (p.skipped) ae.skips++;
        byArtist.set(a, ae);
      }
    }
    const byTrack = (t: Track): PlayAgg => byKey.get(t.id) ?? byKey.get(`${t.title}|${t.artist}`) ?? { plays: 0, ms: 0, skips: 0 };
    return { byTrack, byArtist };
  }, [plays]);

  const select = (nextTab: Tab, id?: string | null) => {
    const p = new URLSearchParams();
    p.set('tab', nextTab);
    if (id) p.set('id', id);
    setParams(p, { replace: false });
  };

  // Build the left-pane list for the current tab.
  const items: ListItem[] = useMemo(() => {
    let list: ListItem[] = [];
    if (tab === 'playlists') {
      list = playlists.map((p) => ({
        id: p.id, title: p.name, subtitle: `Playlist · ${p.trackIds.length} songs${p.origin === 'spotify' ? ' · from Spotify' : ''}`,
        hue: p.hue, added: p.createdAt, pinned: p.pinned, art: p.artUrl, mosaic: p.artUrl ? undefined : playlistMosaic(p, tracksMap),
        played: p.trackIds.reduce((n, id) => n + (tracksMap[id] ? byTrack(tracksMap[id]).plays : 0), 0),
      }));
    } else if (tab === 'artists') {
      const m = new Map<string, Track[]>();
      for (const t of tracks) m.set(t.artist, [...(m.get(t.artist) ?? []), t]);
      list = Array.from(m.entries()).map(([name, ts]) => ({
        id: name, title: name, subtitle: `Artist · ${ts.length} songs`, hue: hueFor(name), round: true, art: artistArt(name, ts, plays),
        added: ts.map((t) => t.addedAt ?? '').sort().reverse()[0] ?? '', played: byArtist.get(name)?.plays ?? 0,
      }));
    } else if (tab === 'albums') {
      const m = new Map<string, Track[]>();
      for (const t of tracks) { const k = `${t.album}|||${t.artist}`; m.set(k, [...(m.get(k) ?? []), t]); }
      list = Array.from(m.entries()).map(([k, ts]) => ({
        id: k, title: ts[0].album, subtitle: `Album · ${ts[0].artist}`, hue: hueFor(ts[0].album), art: ts.map((t) => trackArt(t)).find(Boolean),
        added: ts.map((t) => t.addedAt ?? '').sort().reverse()[0] ?? '', played: ts.reduce((n, t) => n + byTrack(t).plays, 0),
      }));
    } else {
      const source = tab === 'local' ? tracks.filter((t) => t.sources.includes('local')) : tracks;
      list = source.map((t) => ({
        id: t.id, title: t.title, subtitle: tab === 'local' ? (t.features ? 'Analysed' : 'Not analysed') : t.artist,
        hue: t.hue, added: t.addedAt ?? '', played: byTrack(t).plays, art: trackArt(t),
      }));
    }
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((i) => i.title.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q));
    const sorted = list.slice();
    if (sort === 'az') sorted.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'played') sorted.sort((a, b) => b.played - a.played);
    else sorted.sort((a, b) => b.added.localeCompare(a.added));
    // Liked Songs and pinned playlists stay on top of the playlist list.
    if (tab === 'playlists') sorted.sort((a, b) => Number(b.id === 'liked') - Number(a.id === 'liked') || Number(!!b.pinned) - Number(!!a.pinned));
    return sorted;
  }, [tab, playlists, tracks, tracksMap, byTrack, byArtist, query, sort, plays]);

  const activeId = selectedId && items.some((i) => i.id === selectedId) ? selectedId : items[0]?.id ?? null;
  const localCount = useMemo(() => tracks.reduce((n, t) => n + (t.sources.includes('local') ? 1 : 0), 0), [tracks]);
  const libraryEmpty = tracks.length === 0 && playlists.every((p) => p.trackIds.length === 0);

  const newPlaylist = async () => {
    const name = await promptText({ title: 'New playlist', label: 'Playlist name', placeholder: 'e.g. Late nights', confirmText: 'Create' });
    if (!name?.trim()) return;
    const id = createPlaylist(name.trim());
    select('playlists', id);
  };

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 }}>
        <div>
          <h1>Your Library</h1>
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            {playlists.length} playlists · {tracks.length} songs · {localCount} local files
          </div>
        </div>
        {tab === 'playlists' && <button type="button" className="pill" onClick={newPlaylist}><Icon name="plus" size={16} /> New playlist</button>}
      </div>

      <div role="tablist" aria-label="Library sections" className="tabs" style={{ paddingBottom: 20, borderBottom: '1px solid var(--hairline)' }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`pill sm ${tab === t.id ? 'active' : ''}`}
            onClick={() => { setQuery(''); select(t.id); }}>
            {t.label}
          </button>
        ))}
      </div>

      {libraryEmpty && tab !== 'playlists' ? (
        <EmptyState
          title="Your library is empty"
          body="Songs show up here as you add them to playlists, import from Spotify or add your own files. None of that is required: you can just search and listen."
          action={
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              <Link to="/search" className="pill sm">Search for music</Link>
              <Link to="/import" className="pill sm">Import &amp; Connect</Link>
              <button type="button" className="pill sm" onClick={loadSample}>Explore with sample data</button>
            </div>
          }
        />
      ) : (
        <div style={{ display: 'flex', flexWrap: 'nowrap', gap: 32, alignItems: 'flex-start' }}>
          <div style={{ flex: '0 0 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sr-only" htmlFor="lib-search">Search {TABS.find((t) => t.id === tab)?.label}</label>
            <input id="lib-search" className="input" type="search" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={`Search ${TABS.find((t) => t.id === tab)?.label.toLowerCase()}…`}
              value={query} onChange={(e) => setQuery(e.target.value)} style={{ minHeight: 38, fontSize: 13, padding: '0 14px' }} />
            <label className="row muted" style={{ justifyContent: 'space-between', fontSize: 12, gap: 8 }}>
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}
                style={{ minHeight: 32, padding: '0 8px', border: '1px solid var(--border)', background: 'var(--bg)', borderRadius: 999, fontSize: 12 }}>
                <option value="recent">Recently added</option>
                <option value="az">A–Z</option>
                <option value="played">Most played</option>
              </select>
            </label>
            <div role="list" style={{ display: 'flex', flexDirection: 'column', marginTop: 4 }}>
              {items.map((i) => {
                const on = i.id === activeId;
                return (
                  <button key={i.id} role="listitem" type="button" className="cv-row" onClick={() => select(tab, i.id)} aria-current={on ? 'true' : undefined}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px', margin: '0 -8px', border: 'none', borderRadius: 10, cursor: 'pointer', textAlign: 'left', background: on ? 'var(--accent-soft)' : 'transparent' }}>
                    <Cover hue={i.hue} label={i.title} size={40} round={i.round} src={i.art} mosaic={i.mosaic} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="truncate" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: on ? 'var(--accent)' : 'var(--text)' }}>{i.title}</span>
                      <span className="truncate muted" style={{ display: 'block', fontSize: 11 }}>{i.subtitle}</span>
                    </span>
                    {i.pinned && <span style={{ color: 'var(--accent)' }}><Icon name="pin" size={14} label="Pinned" /></span>}
                  </button>
                );
              })}
              {!items.length && (
                <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, padding: '8px 0' }}>
                  {query ? 'Nothing matches that search.' : tab === 'local' ? <>No local files yet. <Link to="/import" className="link">Add some</Link></> : 'Nothing here yet.'}
                </div>
              )}
            </div>
          </div>

          <section aria-label="Details" style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>
            {!activeId ? (
              <EmptyState title="Pick something on the left" />
            ) : tab === 'playlists' ? (
              (() => {
                const pl = playlists.find((p) => p.id === activeId);
                return pl ? <PlaylistDetail key={pl.id} playlist={pl} byTrack={byTrack} onDeleted={() => select('playlists')} /> : null;
              })()
            ) : tab === 'artists' ? (
              <ArtistDetail name={activeId} tracks={tracks.filter((t) => t.artist === activeId)} agg={byArtist.get(activeId)} byTrack={byTrack} />
            ) : tab === 'albums' ? (
              <AlbumDetail tracks={tracks.filter((t) => `${t.album}|||${t.artist}` === activeId)} />
            ) : tracksMap[activeId] ? (
              tab === 'local'
                ? <LocalDetail track={tracksMap[activeId]} />
                : <SongDetail track={tracksMap[activeId]} agg={byTrack(tracksMap[activeId])} playlists={playlists} />
            ) : null}
          </section>
        </div>
      )}

      {libraryEmpty && tab === 'playlists' && (
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          Your library is empty for now. <Link to="/search" className="link">Search for music</Link>, <Link to="/import" className="link">import from Spotify</Link>,
          or <button type="button" onClick={loadSample} className="link" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}>explore with sample data</button>.
        </div>
      )}
    </div>
  );
}

function PlaylistDetail({ playlist, byTrack, onDeleted }: { playlist: Playlist; byTrack: (t: Track) => PlayAgg; onDeleted: () => void }) {
  const tracksMap = useDrift((s) => s.tracks);
  const playPlaylist = useDrift((s) => s.playPlaylist);
  const playTrack = useDrift((s) => s.playTrack);
  const updatePlaylist = useDrift((s) => s.updatePlaylist);
  const deletePlaylist = useDrift((s) => s.deletePlaylist);
  const togglePin = useDrift((s) => s.togglePin);
  const currentId = useDrift((s) => s.currentId);

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(playlist.name);
  const [draftDesc, setDraftDesc] = useState(playlist.description ?? '');
  const [draftHue, setDraftHue] = useState(playlist.hue);
  const [draftIds, setDraftIds] = useState<string[]>(playlist.trackIds);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const ids = editing ? draftIds : playlist.trackIds;
  const list = ids.map((id) => tracksMap[id]).filter((t): t is Track => !!t);
  const totalMs = list.reduce((n, t) => n + t.durationMs, 0);

  const startEdit = () => {
    setDraftName(playlist.name); setDraftDesc(playlist.description ?? ''); setDraftHue(playlist.hue); setDraftIds(playlist.trackIds);
    setEditing(true);
  };
  const save = () => {
    updatePlaylist(playlist.id, { name: draftName.trim() || playlist.name, description: draftDesc.trim() || undefined, hue: draftHue, trackIds: draftIds });
    setEditing(false);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draftIds.length || from === to) return;
    const next = draftIds.slice();
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    setDraftIds(next);
  };
  const remove = (idx: number) => setDraftIds(draftIds.filter((_, i) => i !== idx));
  const del = () => {
    if (window.confirm(`Delete "${playlist.name}"? This can't be undone.`)) { deletePlaylist(playlist.id); onDeleted(); }
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 28, paddingBottom: 24, borderBottom: '1px solid var(--hairline)' }}>
        <div style={{ width: 200, flex: 'none', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
          {editing
            ? <Cover hue={draftHue} label={draftName} size={200} radius="var(--radius-art)" src={playlist.artUrl} mosaic={playlist.artUrl ? undefined : playlistMosaic(playlist, tracksMap)} />
            : <PlaylistCover playlist={playlist} tracks={tracksMap} size={200} radius="var(--radius-art)" />}
          {editing && !playlist.artUrl && <button type="button" className="pill sm" onClick={() => setDraftHue((draftHue + 47) % 360)}>Change colour</button>}
        </div>
        <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="eyebrow">{playlist.origin === 'spotify' ? 'Playlist · imported from Spotify' : 'Playlist'}</div>
          {editing ? (
            <>
              <label className="muted" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>Name
                <input className="input" autoComplete="off" value={draftName} onChange={(e) => setDraftName(e.target.value)} style={{ borderRadius: 12 }} />
              </label>
              <label className="muted" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>Description
                <textarea value={draftDesc} onChange={(e) => setDraftDesc(e.target.value)} rows={2} placeholder="Add an optional description"
                  style={{ padding: '10px 14px', border: '1px solid var(--border)', background: 'transparent', borderRadius: 12, resize: 'vertical', fontSize: 14 }} />
              </label>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                <button type="button" className="pill primary" onClick={save}>Done</button>
                <button type="button" className="pill" onClick={() => setEditing(false)}>Cancel</button>
                {playlist.id !== 'liked' && <button type="button" className="pill danger" onClick={del} style={{ marginLeft: 'auto' }}>Delete playlist</button>}
              </div>
            </>
          ) : (
            <>
              <h1 className="truncate">{playlist.name}</h1>
              {playlist.description && <div className="muted" style={{ fontSize: 13 }}>{playlist.description}</div>}
              <div className="muted" style={{ fontSize: 13 }}>{list.length} songs · {totalDuration(totalMs)}</div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <button type="button" className="pill primary" onClick={() => playPlaylist(playlist.id, { shuffle: false })} disabled={!list.length}><Icon name="play" size={14} /> Play</button>
                <button type="button" className="pill" onClick={() => playPlaylist(playlist.id, { shuffle: true })} disabled={!list.length}><Icon name="shuffle" size={14} /> Shuffle</button>
                <button type="button" className="pill" onClick={startEdit}><Icon name="edit" size={14} /> Edit playlist</button>
                <button type="button" className={`pill ${playlist.pinned ? 'active' : ''}`} onClick={() => togglePin(playlist.id)} aria-pressed={!!playlist.pinned}>
                  <Icon name="pin" size={14} /> {playlist.pinned ? 'Pinned' : 'Pin to Home'}
                </button>
              </div>
              <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>Songs you add here steer Smart Flow and play before it in Up next.</div>
            </>
          )}
        </div>
      </div>

      <div>
        {!list.length && (
          <EmptyState title="No songs yet" body="Add songs from Search, Similar Songs or the Now Playing panel with + Playlist." action={<Link to="/search" className="pill sm">Find songs</Link>} />
        )}
        {list.map((t, i) => {
          const playing = currentId === t.id;
          return (
            <div key={`${t.id}-${i}`} className={editing ? 'list-row' : 'list-row cv-row'}
              draggable={editing}
              onDragStart={(e) => { if (!editing) return; setDragIdx(i); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => { if (editing && dragIdx != null) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); if (dragIdx != null) move(dragIdx, i); setDragIdx(null); }}
              onDragEnd={() => setDragIdx(null)}
              style={{ opacity: dragIdx === i ? 0.4 : 1 }}>
              {editing ? (
                <span aria-hidden title="Drag to reorder" style={{ cursor: 'grab', color: 'var(--text-faint)', display: 'flex' }}><Icon name="drag" size={16} /></span>
              ) : (
                <span style={{ width: 24, fontFamily: 'var(--font-head)', fontSize: 13, color: 'var(--text-muted)' }}>{i + 1}</span>
              )}
              <button type="button" onClick={() => !editing && playTrack(t.id, { playlistId: playlist.id, queue: list.slice(i + 1).map((x) => ({ trackId: x.id, reason: 'in your playlist', from: 'playlist' as const })) })}
                aria-label={editing ? t.title : `Play ${t.title}`} disabled={editing}
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: editing ? 'default' : 'pointer', display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }}>
                <TrackCover track={t} />
                <span style={{ minWidth: 0 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <span className="truncate" style={{ fontWeight: 600, color: playing ? 'var(--accent)' : 'var(--text)' }}>{t.title}</span>
                    {t.sources.map((s) => <SourceBadge key={s} source={s} />)}
                  </span>
                  <span className="truncate muted" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{t.artist}</span>
                </span>
              </button>
              <span className="truncate muted" style={{ flex: '0 1 180px', fontSize: 12 }}>{t.album}</span>
              {!editing && <span className="muted" style={{ fontSize: 12, width: 40, textAlign: 'right' }}>{byTrack(t).plays ? `${byTrack(t).plays}×` : ''}</span>}
              <span className="muted" style={{ fontSize: 12, width: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatMs(t.durationMs)}</span>
              {editing && (
                <span className="row" style={{ gap: 4 }}>
                  <button type="button" className="icon-btn sm" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${t.title} up`}>↑</button>
                  <button type="button" className="icon-btn sm" onClick={() => move(i, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${t.title} down`}>↓</button>
                  <button type="button" className="icon-btn sm" onClick={() => remove(i)} aria-label={`Remove ${t.title} from playlist`} style={{ color: 'var(--danger)' }}><Icon name="close" size={16} /></button>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function ArtistDetail({ name, tracks, agg, byTrack }: { name: string; tracks: Track[]; agg?: PlayAgg; byTrack: (t: Track) => PlayAgg }) {
  const playTrack = useDrift((s) => s.playTrack);
  const sorted = tracks.slice().sort((a, b) => byTrack(b).plays - byTrack(a).plays);
  const top = sorted[0];
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 28, paddingBottom: 24, borderBottom: '1px solid var(--hairline)' }}>
        <Cover hue={hueFor(name)} label={name} size={200} round src={artistArt(name, tracks)} />
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="eyebrow">Artist</div>
          <h1 className="truncate">{name}</h1>
          <div className="row" style={{ gap: 28, marginTop: 6 }}>
            <div><div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{minutes(agg?.ms ?? 0)}</div><div className="muted" style={{ fontSize: 12 }}>you've listened</div></div>
            <div><div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{(agg?.plays ?? 0).toLocaleString()}</div><div className="muted" style={{ fontSize: 12 }}>streams</div></div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {top && <button type="button" className="pill primary" onClick={() => playTrack(top.id, { queue: sorted.slice(1).map((t) => ({ trackId: t.id, reason: `more ${name}`, from: 'manual' as const })) })}><Icon name="play" size={14} /> Play</button>}
            {top && <Link to={`/similar?seed=${encodeURIComponent(top.id)}`} className="pill">Find similar</Link>}
            <Link to={`/artist?name=${encodeURIComponent(name)}`} className="pill">See all their songs &amp; albums</Link>
          </div>
        </div>
      </div>
      <div>
        <h2 style={{ marginBottom: 8 }}>Their songs in your library</h2>
        {sorted.map((t, i) => (
          <SimpleRow key={t.id} track={t} index={i + 1} right={<span className="muted" style={{ fontSize: 12 }}>{byTrack(t).plays ? `${byTrack(t).plays} plays` : 'not played yet'}</span>} />
        ))}
      </div>
    </>
  );
}

function AlbumDetail({ tracks }: { tracks: Track[] }) {
  const playTrack = useDrift((s) => s.playTrack);
  if (!tracks.length) return null;
  const first = tracks[0];
  const totalMs = tracks.reduce((n, t) => n + t.durationMs, 0);
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 28, paddingBottom: 24, borderBottom: '1px solid var(--hairline)' }}>
        <Cover hue={hueFor(first.album)} label={first.album} size={200} radius="var(--radius-art)" src={tracks.map((t) => trackArt(t, true)).find(Boolean)} />
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="eyebrow">Album</div>
          <h1 className="truncate">{first.album}</h1>
          <div className="muted" style={{ fontSize: 13 }}>{first.artist} · {tracks.length} songs in your library · {totalDuration(totalMs)}</div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button type="button" className="pill primary" onClick={() => playTrack(first.id, { queue: tracks.slice(1).map((t) => ({ trackId: t.id, reason: 'from this album', from: 'manual' as const })) })}><Icon name="play" size={14} /> Play</button>
          </div>
        </div>
      </div>
      <div>{tracks.map((t, i) => <SimpleRow key={t.id} track={t} index={i + 1} right={<span className="muted" style={{ fontSize: 12 }}>{formatMs(t.durationMs)}</span>} />)}</div>
    </>
  );
}

function SongDetail({ track, agg, playlists }: { track: Track; agg: PlayAgg; playlists: Playlist[] }) {
  const playTrack = useDrift((s) => s.playTrack);
  const inPlaylists = playlists.filter((p) => p.trackIds.includes(track.id));
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 28, paddingBottom: 24, borderBottom: '1px solid var(--hairline)' }}>
        <div style={{ width: 200, flex: 'none' }}><TrackCover track={track} fill radius="var(--radius-art)" /></div>
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="row" style={{ gap: 6 }}><span className="eyebrow">Song</span>{track.sources.map((s) => <SourceBadge key={s} source={s} />)}</div>
          <h1 className="truncate">{track.title}</h1>
          <div className="muted" style={{ fontSize: 13 }}>{track.artist} · {track.album} · {formatMs(track.durationMs)}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <button type="button" className="pill primary" onClick={() => playTrack(track.id)}><Icon name="play" size={14} /> Play</button>
            <AddToPlaylist trackId={track.id} />
            <Link to={`/similar?seed=${encodeURIComponent(track.id)}`} className="pill sm">Find similar</Link>
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 20 }}>
        <Stat value={agg.plays.toLocaleString()} label="times you've played it" />
        <Stat value={minutes(agg.ms)} label="listened" />
        <Stat value={agg.plays ? `${Math.round((agg.skips / agg.plays) * 100)}%` : '–'} label="skip rate" />
      </div>
      <div>
        <h2 style={{ marginBottom: 8 }}>In your playlists</h2>
        {inPlaylists.length ? inPlaylists.map((p) => (
          <Link key={p.id} to={`/library?tab=playlists&id=${encodeURIComponent(p.id)}`} className="list-row" style={{ textDecoration: 'none' }}>
            <Cover hue={p.hue} label={p.name} size={36} src={p.artUrl ?? trackArt(track)} />
            <span className="truncate" style={{ fontWeight: 600 }}>{p.name}</span>
          </Link>
        )) : <div className="muted" style={{ fontSize: 13 }}>Not in any playlist yet. Adding it to one steers Smart Flow towards songs like it.</div>}
      </div>
    </>
  );
}

function LocalDetail({ track }: { track: Track }) {
  const playTrack = useDrift((s) => s.playTrack);
  const f = track.features;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: 28, paddingBottom: 24, borderBottom: '1px solid var(--hairline)' }}>
        <div style={{ width: 200, flex: 'none' }}><TrackCover track={track} fill radius="var(--radius-art)" /></div>
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="row" style={{ gap: 6 }}><span className="eyebrow">Local file</span><SourceBadge source="local" /></div>
          <h1 className="truncate">{track.title}</h1>
          <div className="muted" style={{ fontSize: 13 }}>{track.artist} · {track.album} · {formatMs(track.durationMs)}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <button type="button" className="pill primary" onClick={() => playTrack(track.id)}><Icon name="play" size={14} /> Play</button>
            <AddToPlaylist trackId={track.id} />
            <Link to="/import" className="pill sm">Add more files</Link>
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 20 }}>
        <Stat value={f ? 'Analysed' : 'Not analysed'} label="Smart Flow analysis" small />
        <Stat value={f?.tempo != null ? `${Math.round(f.tempo)} bpm` : '–'} label="tempo" small />
        <Stat value={f?.energy != null ? `${Math.round(f.energy * 100)}%` : '–'} label="energy" small />
        <Stat value={track.spotifyUri ? 'Matched' : 'No match'} label="on Spotify" small />
      </div>
      {!f && <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>This file hasn't been analysed yet, so Smart Flow matches it by genre only. Analysis runs from <Link to="/import" className="link">Import &amp; Connect</Link>.</div>}
      {!track.spotifyUri && <div className="faint" style={{ fontSize: 12 }}>No Spotify match: plays of this file count on their own in your stats.</div>}
    </>
  );
}

function Stat({ value, label, small }: { value: string; label: string; small?: boolean }) {
  return (
    <div style={{ paddingLeft: 14, borderLeft: '1px solid var(--border)', minWidth: 0 }}>
      <div className="head truncate" style={{ fontSize: small ? 16 : 22, fontWeight: 700 }}>{value}</div>
      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{label}</div>
    </div>
  );
}

function SimpleRow({ track, index, right }: { track: Track; index: number; right?: React.ReactNode }) {
  const playTrack = useDrift((s) => s.playTrack);
  const currentId = useDrift((s) => s.currentId);
  return (
    <div className="list-row">
      <span style={{ width: 24, fontFamily: 'var(--font-head)', fontSize: 13, color: 'var(--text-muted)' }}>{index}</span>
      <button type="button" onClick={() => playTrack(track.id)} aria-label={`Play ${track.title}`}
        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }}>
        <TrackCover track={track} />
        <span style={{ minWidth: 0 }}>
          <span className="row" style={{ gap: 8 }}>
            <span className="truncate" style={{ fontWeight: 600, color: currentId === track.id ? 'var(--accent)' : 'var(--text)' }}>{track.title}</span>
            {track.sources.map((s) => <SourceBadge key={s} source={s} />)}
          </span>
          <span className="truncate muted" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{track.album}</span>
        </span>
      </button>
      {right}
    </div>
  );
}
