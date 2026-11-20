// Similar Songs: pick a seed song, get songs like it. Adding results to a playlist steers the list.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { getSimilar, type FlowContext, type Scored } from '../lib/smartflow';
import { searchLibrary } from '../lib/search';
import { Icon } from '../components/Icon';
import { EmptyState, SourceBadge, TrackCover } from '../components/ui';
import { promptText, toast } from '../components/Dialog';
import type { Track } from '../types';

function mostPlayedId(plays: { trackId?: string }[]): string | null {
  const c = new Map<string, number>();
  for (const p of plays) if (p.trackId) c.set(p.trackId, (c.get(p.trackId) ?? 0) + 1);
  let best: string | null = null, n = 0;
  for (const [id, v] of c) if (v > n) { best = id; n = v; }
  return best;
}

// Deterministic jitter so Refresh reshuffles but the list is stable between renders.
function jitter(id: string, round: number): number {
  let h = 2166136261 ^ round;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

export default function SimilarPage() {
  const [params, setParams] = useSearchParams();
  const tracks = useDrift((s) => s.tracks);
  const plays = useDrift((s) => s.plays);
  const playlists = useDrift((s) => s.playlists);
  const settings = useDrift((s) => s.settings);
  const currentId = useDrift((s) => s.currentId);
  const playTrack = useDrift((s) => s.playTrack);
  const enqueue = useDrift((s) => s.enqueue);
  const addToPlaylist = useDrift((s) => s.addToPlaylist);
  const removeFromPlaylist = useDrift((s) => s.removeFromPlaylist);
  const createPlaylist = useDrift((s) => s.createPlaylist);

  const topId = useMemo(() => mostPlayedId(plays), [plays]);
  const recentAddedId = useMemo(() => {
    const list = Object.values(tracks).filter((t) => t.addedAt).sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? ''));
    return list[0]?.id ?? null;
  }, [tracks]);

  // The starting song is sticky: chosen once (from ?seed=, else what's playing, else your #1 track) and
  // only changed when you explicitly pick a new one. Playing results never moves it.
  const urlSeed = params.get('seed');
  const [seedId, setSeedId] = useState<string | null>(() => {
    if (urlSeed && tracks[urlSeed]) return urlSeed;
    if (currentId && tracks[currentId]) return currentId;
    return topId && tracks[topId] ? topId : null;
  });
  // Follow explicit seed changes coming through the URL (e.g. "Find similar" links from other pages).
  useEffect(() => {
    if (urlSeed && urlSeed !== seedId && tracks[urlSeed]) setSeedId(urlSeed);
  }, [urlSeed, tracks, seedId]);
  // Library may still be loading on first render: fill in a default seed once it's available.
  useEffect(() => {
    if (seedId && tracks[seedId]) return;
    const fallback = (urlSeed && tracks[urlSeed] ? urlSeed : null) ?? (currentId && tracks[currentId] ? currentId : null) ?? (topId && tracks[topId] ? topId : null);
    if (fallback && fallback !== seedId) {
      setSeedId(fallback);
      if (!urlSeed) setParams({ seed: fallback }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, topId]);
  const seed: Track | null = seedId && tracks[seedId] ? tracks[seedId] : null;

  const [targetPl, setTargetPl] = useState<string>(() => playlists[0]?.id ?? 'liked');
  const [added, setAdded] = useState<{ trackId: string; playlistId: string }[]>([]);
  const [round, setRound] = useState(0);
  const [seenTop, setSeenTop] = useState<string[]>([]);
  const [savedMsg, setSavedMsg] = useState('');

  // New seed → start fresh.
  const lastSeed = useRef(seedId);
  useEffect(() => {
    if (lastSeed.current !== seedId) { lastSeed.current = seedId; setAdded([]); setRound(0); setSeenTop([]); }
  }, [seedId]);
  useEffect(() => { if (!playlists.some((p) => p.id === targetPl) && playlists[0]) setTargetPl(playlists[0].id); }, [playlists, targetPl]);

  const pickSeed = (id: string) => { setSeedId(id); setParams({ seed: id }); };

  const results: Scored[] = useMemo(() => {
    if (!seed) return [];
    const addedIds = added.map((a) => a.trackId);
    const ctx: FlowContext = {
      tracks, plays, playlists, mode: settings.flowMode, playlistsSteer: false,
      hideExplicit: settings.hideExplicit, allowYoutubeOnly: settings.allowYoutubeOnly,
      exclude: new Set([seed.id, ...addedIds]),
    };
    const N = Object.keys(tracks).length;
    const base = getSimilar(seed, ctx, N);
    const combined = new Map<string, { s: Scored; total: number }>();
    for (const r of base) combined.set(r.track.id, { s: r, total: r.score * 2 });
    const extra = addedIds.map((id) => tracks[id]).filter(Boolean);
    for (const a of extra) {
      for (const r of getSimilar(a, ctx, N)) {
        const e = combined.get(r.track.id);
        if (e) {
          e.total += r.score;
          if (r.score > e.s.score) e.s = { ...e.s, reason: `like ${a.title}` };
        } else combined.set(r.track.id, { s: { ...r, reason: `like ${a.title}` }, total: r.score });
      }
    }
    const denom = 2 + extra.length;
    let list = Array.from(combined.values()).map(({ s, total }) => ({ ...s, score: total / denom }));
    if (round > 0) {
      const seen = new Set(seenTop);
      list = list.map((s) => ({ ...s, score: s.score * (seen.has(s.track.id) ? 0.6 : 1) + jitter(s.track.id, round) * 0.08 }));
    }
    list.sort((a, b) => b.score - a.score);
    return list.slice(0, 16);
  }, [seed, added, tracks, plays, playlists, settings.flowMode, settings.hideExplicit, settings.allowYoutubeOnly, round, seenTop]);

  const maxScore = results[0]?.score || 1;
  const matchPct = (s: number) => Math.round(Math.min(99, (s / maxScore) * 92 + 4));

  const addResult = (trackId: string) => {
    addToPlaylist(targetPl, trackId);
    const plName = playlists.find((p) => p.id === targetPl)?.name ?? 'your playlist';
    toast(`Added “${tracks[trackId]?.title ?? 'song'}” to ${plName}`);
    setAdded((a) => (a.some((x) => x.trackId === trackId) ? a : [...a, { trackId, playlistId: targetPl }]));
  };
  const removeAdded = (trackId: string) => {
    const a = added.find((x) => x.trackId === trackId);
    if (a) removeFromPlaylist(a.playlistId, trackId);
    setAdded((list) => list.filter((x) => x.trackId !== trackId));
  };
  const refresh = () => { setSeenTop((s) => [...s, ...results.slice(0, 8).map((r) => r.track.id)]); setRound((r) => r + 1); };
  const playAsFlow = () => {
    if (!seed) return;
    playTrack(seed.id, { queue: results.map((r) => ({ trackId: r.track.id, reason: `Smart Flow: ${r.reason}`, from: 'flow' as const })) });
  };
  const saveAsPlaylist = async () => {
    if (!seed) return;
    const name = await promptText({ title: 'Save as playlist', label: 'Playlist name', initial: `Like ${seed.title}`, confirmText: 'Save' });
    if (!name?.trim()) return;
    createPlaylist(name.trim(), [seed.id, ...results.map((r) => r.track.id)]);
    toast(`Saved “${name.trim()}” to your library`);
    setSavedMsg(`Saved “${name.trim()}” to your library`);
    window.setTimeout(() => setSavedMsg(''), 4000);
  };

  const n = added.length;
  const top = results.slice(0, 4);
  const rest = results.slice(4);
  const isAdded = (id: string) => added.some((a) => a.trackId === id) || !!playlists.find((p) => p.id === targetPl)?.trackIds.includes(id);

  return (
    <div className="page" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 48 }}>
      <aside aria-label="Seed and added songs" style={{ flex: '1 1 240px', maxWidth: 300, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 28 }}>
        <SeedPicker tracks={tracks} onPick={pickSeed} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 14, paddingBottom: 28, borderBottom: '1px solid var(--hairline)' }}>
          <div className="eyebrow">Starting from</div>
          {seed ? (
            <>
              <div style={{ width: 180 }}><TrackCover track={seed} fill radius="var(--radius-art)" /></div>
              <div>
                <h1 style={{ fontSize: 20 }}>{seed.title}</h1>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{seed.artist}</div>
              </div>
            </>
          ) : (
            <div style={{ width: 180, aspectRatio: '1 / 1', borderRadius: 'var(--radius-art)', border: '1px dashed var(--border-strong)' }} />
          )}
          <div className="muted" style={{ fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
            Quick picks:
            {currentId && tracks[currentId] && <button type="button" className="link" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, fontSize: 12 }} onClick={() => pickSeed(currentId)}>Now playing</button>}
            {topId && tracks[topId] && <button type="button" className="link" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, fontSize: 12 }} onClick={() => pickSeed(topId)}>Your #1 track</button>}
            {recentAddedId && <button type="button" className="link" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, fontSize: 12 }} onClick={() => pickSeed(recentAddedId)}>Recently added</button>}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="muted" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            Adding songs to
            <select value={targetPl} onChange={(e) => setTargetPl(e.target.value)}
              style={{ minHeight: 40, padding: '0 12px', border: '1px solid var(--border)', background: 'var(--bg)', borderRadius: 999, fontSize: 13 }}>
              {playlists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ fontSize: 14 }}>Added to playlist</h2>
            {n > 0 && <button type="button" className="link" style={{ border: 'none', background: 'none', cursor: 'pointer' }} onClick={() => added.forEach((a) => removeAdded(a.trackId))}>Clear</button>}
          </div>
          {n === 0 ? (
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>Add songs with + Playlist. Each song you add pulls these results closer to it, and it joins your Up next when that playlist is playing.</div>
          ) : added.map((a) => {
            const t = tracks[a.trackId];
            if (!t) return null;
            return (
              <div key={a.trackId} className="row" style={{ gap: 10 }}>
                <TrackCover track={t} size={32} />
                <div className="truncate" style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{t.title}</div>
                <button type="button" className="icon-btn sm" aria-label={`Remove ${t.title} from playlist`} onClick={() => removeAdded(a.trackId)}><Icon name="close" size={14} /></button>
              </div>
            );
          })}
        </div>
      </aside>

      <section aria-label="Results" style={{ flex: '999 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 28 }}>
        {!seed ? (
          <EmptyState title="Pick a song to start" body={Object.keys(tracks).length ? 'Search for any song on the left and Drift will find songs like it.' : 'Your library is empty. Add music on Import & Connect (or load the sample library) first.'}
            action={!Object.keys(tracks).length ? <Link to="/import" className="pill sm">Import & Connect</Link> : undefined} />
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, paddingBottom: 16, borderBottom: '1px solid var(--hairline)' }}>
              <div>
                <h2 style={{ fontSize: 18 }}>{n ? `Tuned to ${seed.title} + ${n} added song${n > 1 ? 's' : ''}` : `Because you picked “${seed.title}”`}</h2>
                <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                  {n ? `Leaning towards the songs you added to ${playlists.find((p) => p.id === targetPl)?.name ?? 'your playlist'}` : 'Add songs to a playlist to steer these results'}
                  {round > 0 ? ` · refreshed ${round}×` : ''}
                </div>
                {savedMsg && <div role="status" style={{ fontSize: 12, color: 'var(--accent)', marginTop: 6 }}>{savedMsg}</div>}
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="pill" onClick={refresh}><Icon name="refresh" size={14} /> Refresh</button>
                <button type="button" className="pill primary" onClick={playAsFlow} disabled={!results.length}>Play as Smart Flow</button>
                <button type="button" className="pill" onClick={() => void saveAsPlaylist()} disabled={!results.length}>Save as playlist</button>
              </div>
            </div>

            {!results.length && <EmptyState title="No similar songs yet" body="Your library needs a few more songs before Drift can find matches." />}

            {top.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 14 }}>Top picks</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 24 }}>
                  {top.map((r) => (
                    <div key={r.track.id} style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                      <div style={{ position: 'relative' }}>
                        <button type="button" onClick={() => playTrack(r.track.id)} aria-label={`Play ${r.track.title}`} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', width: '100%', display: 'block' }}>
                          <TrackCover track={r.track} fill radius="var(--radius-card)" />
                        </button>
                        <button type="button" onClick={() => addResult(r.track.id)} disabled={isAdded(r.track.id)}
                          aria-label={isAdded(r.track.id) ? `${r.track.title} added to playlist` : `Add ${r.track.title} to playlist`}
                          style={{ position: 'absolute', right: 10, bottom: 10, width: 40, height: 40, borderRadius: 999, border: 'none', cursor: 'pointer', fontWeight: 700, background: isAdded(r.track.id) ? 'var(--accent)' : 'var(--bg-raised)', color: isAdded(r.track.id) ? 'var(--accent-text)' : 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name={isAdded(r.track.id) ? 'check' : 'plus'} size={16} />
                        </button>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                          <span className="truncate" style={{ fontWeight: 600 }}>{r.track.title}</span>
                          <SourceBadge source={r.track.sources[0]} />
                        </div>
                        <div className="truncate muted" style={{ fontSize: 12, marginTop: 3 }}>{r.track.artist} · {r.reason}</div>
                      </div>
                      <div className="row muted" style={{ fontSize: 11, justifyContent: 'space-between' }}>
                        <span>{matchPct(r.score)}% match</span>
                        <button type="button" className="link" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: 11 }} onClick={() => pickSeed(r.track.id)}>Start from this</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rest.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 4 }}>More like this</div>
                {rest.map((r, i) => (
                  <div key={r.track.id} className="list-row">
                    <span style={{ width: 24, fontFamily: 'var(--font-head)', fontSize: 13, color: 'var(--text-muted)' }}>{i + 5}</span>
                    <TrackCover track={r.track} />
                    <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="truncate" style={{ fontWeight: 600 }}>{r.track.title}</span>
                        {r.track.sources.map((s) => <SourceBadge key={s} source={s} />)}
                      </div>
                      <div className="truncate muted" style={{ fontSize: 12, marginTop: 2 }}>{r.track.artist} · {r.reason}</div>
                    </div>
                    <span className="muted" style={{ width: 80, textAlign: 'right', fontSize: 12 }}>{matchPct(r.score)}% match</span>
                    <button type="button" className={`pill sm ${isAdded(r.track.id) ? 'active' : ''}`} onClick={() => addResult(r.track.id)} disabled={isAdded(r.track.id)} style={{ minWidth: 96 }}
                      aria-label={isAdded(r.track.id) ? `${r.track.title} added to playlist` : `Add ${r.track.title} to playlist`}>
                      {isAdded(r.track.id) ? <><Icon name="check" size={14} /> Added</> : <><Icon name="plus" size={14} /> Playlist</>}
                    </button>
                    <button type="button" className="icon-btn outline sm" aria-label={`Play ${r.track.title}`} onClick={() => playTrack(r.track.id)}><Icon name="play" size={12} /></button>
                    <button type="button" className="icon-btn outline sm" aria-label={`Add ${r.track.title} to queue`} title="Add to queue" onClick={() => { enqueue(r.track.id, 'from Similar Songs'); toast(`Queued “${r.track.title}”`); }}><Icon name="plus" size={14} /></button>
                    <button type="button" className="icon-btn outline sm" aria-label={`Use ${r.track.title} as the starting song`} title="Use as starting song" onClick={() => pickSeed(r.track.id)}><Icon name="similar" size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function SeedPicker({ tracks, onPick }: { tracks: Record<string, Track>; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const list = useMemo(() => (q.trim() ? searchLibrary(q, Object.values(tracks), []).songs.slice(0, 8).map((s) => s.track) : []), [q, tracks]);
  return (
    <div style={{ position: 'relative' }}>
      <label htmlFor="seed-search" className="sr-only">Start from a song</label>
      <input id="seed-search" type="search" className="input" placeholder="Search any song…" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)} autoComplete="off" autoCorrect="off" spellCheck={false}
        role="combobox" aria-expanded={open && list.length > 0} aria-controls="seed-results" />
      {open && list.length > 0 && (
        <div id="seed-results" role="listbox" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 40, background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 12, padding: 6, boxShadow: '0 12px 32px rgba(0,0,0,0.35)' }}>
          {list.map((t) => (
            <button key={t.id} type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(t.id); setQ(''); setOpen(false); }}
              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: 8, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', textAlign: 'left' }}>
              <TrackCover track={t} size={32} />
              <div style={{ minWidth: 0 }}>
                <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{t.title}</div>
                <div className="truncate muted" style={{ fontSize: 11 }}>{t.artist}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
