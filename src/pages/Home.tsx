// Home (chosen design H5): greeting + search, Your go-tos (pins + recently played),
// Jump into a playlist, Start a Smart Flow, Your week.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Cover, TrackCover, EmptyState, PlaylistCover } from '../components/ui';
import { Icon } from '../components/Icon';
import type { Play, Track } from '../types';
import { soundCoverage, useEnrichStatus } from '../lib/enrich';
import { daySlotFor, moodPool, moodsForSlot, msUntilNextSlot, pickMoodSeed, pushRecentSearch, type Mood } from '../lib/search';
import { MOOD_TARGETS } from '../lib/smartflow';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Find the Drift track for a play (by id, else by title + artist). */
function trackForPlay(p: Play, tracks: Record<string, Track>, byName: Map<string, Track>): Track | undefined {
  if (p.trackId && tracks[p.trackId]) return tracks[p.trackId];
  return byName.get(`${p.master_metadata_track_name}|${p.master_metadata_album_artist_name}`);
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export default function HomePage() {
  const navigate = useNavigate();
  const displayName = useDrift((s) => s.settings.displayName);
  const firstName = displayName.trim().split(/\s+/)[0] ?? '';
  const tracks = useDrift((s) => s.tracks);
  const playlists = useDrift((s) => s.playlists);
  const plays = useDrift((s) => s.plays);
  const togglePin = useDrift((s) => s.togglePin);
  const playTrack = useDrift((s) => s.playTrack);
  const startMoodFlow = useDrift((s) => s.startMoodFlow);
  const [moodNote, setMoodNote] = useState<string | null>(null);
  const enrich = useEnrichStatus();
  const playPlaylist = useDrift((s) => s.playPlaylist);
  const loadSample = useDrift((s) => s.loadSample);

  const [query, setQuery] = useState('');
  const [editingPins, setEditingPins] = useState(false);

  const trackList = useMemo(() => Object.values(tracks), [tracks]);
  const byName = useMemo(() => new Map(trackList.map((t) => [`${t.title}|${t.artist}`, t])), [trackList]);
  const libraryEmpty = trackList.length === 0;

  const pinned = playlists.filter((p) => p.pinned);
  const unpinned = playlists.filter((p) => !p.pinned);

  // Go-tos: pinned first, then the playlists you play from most (by plays of their songs), up to 6.
  const goTos = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of plays) {
      const id = p.trackId ?? trackForPlay(p, tracks, byName)?.id;
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const scored = playlists
      .filter((pl) => !pl.pinned && pl.trackIds.length)
      .map((pl) => ({ pl, n: pl.trackIds.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .map((x) => x.pl);
    return [...pinned, ...scored].slice(0, Math.max(6, pinned.length));
  }, [plays, playlists, pinned, tracks, byName]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (let i = plays.length - 1; i >= 0 && out.length < 6; i--) {
      const t = trackForPlay(plays[i], tracks, byName);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
    }
    return out;
  }, [plays, tracks, byName]);

  // Smart Flow moods for the current time of day; re-checked when the next slot starts
  // (and when the tab becomes visible again, in case the computer slept past a boundary).
  const [daySlot, setDaySlot] = useState(() => daySlotFor());
  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      setDaySlot((cur) => { const next = daySlotFor(); return next.slot === cur.slot ? cur : next; });
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, msUntilNextSlot() + 1000);
    };
    timer = window.setTimeout(refresh, msUntilNextSlot() + 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  const moods = useMemo(() => moodsForSlot(daySlot), [daySlot]);

  // Same behaviour as the mood tiles on Search: a full mood flow when Drift knows the mood,
  // otherwise start from the best-fitting song and let Smart Flow follow it.
  const playMood = (m: Mood) => {
    setMoodNote(null);
    if (MOOD_TARGETS[m.name] && startMoodFlow(m.name)) return;
    const seed = pickMoodSeed(m, moodPool(m, trackList, plays));
    if (!seed) return;
    playTrack(seed.id);
    if (m.target && !trackList.some((t) => t.features?.energy != null)) {
      const c = soundCoverage(useDrift.getState().tracks);
      setMoodNote(enrich.running
        ? `Started with a random song: Drift is still learning how your songs sound (${enrich.soundDone} of ${enrich.soundTotal} checked), so moods will fit better in a moment.`
        : `Started with a random song: Drift doesn't know how your songs sound yet (${c.withSound} of ${c.total} analysed). Check Import & Connect › Song analysis.`);
    }
  };

  // Your week
  const week = useMemo(() => {
    const since = Date.now() - 7 * 86400000;
    const recentPlays = plays.filter((p) => Date.parse(p.ts) >= since);
    if (!recentPlays.length) return null;
    const minutes = Math.round(recentPlays.reduce((a, p) => a + p.ms_played, 0) / 60000);
    const count = (key: (p: Play) => string | null) => {
      const m = new Map<string, number>();
      for (const p of recentPlays) { const k = key(p); if (k) m.set(k, (m.get(k) ?? 0) + p.ms_played); }
      return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
    };
    const topArtist = count((p) => p.master_metadata_album_artist_name);
    const topSong = count((p) => p.master_metadata_track_name);
    const days = new Set(plays.map((p) => dayKey(new Date(p.ts))));
    let streak = 0;
    const d = new Date();
    if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // today not listened yet still keeps yesterday's streak
    while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
    return [
      { value: minutes.toLocaleString(), label: 'minutes this week' },
      { value: topArtist, label: 'top artist' },
      { value: topSong, label: 'top song' },
      { value: `${streak} day${streak === 1 ? '' : 's'}`, label: 'listening streak' },
    ];
  }, [plays]);

  const tryFlow = () => {
    loadSample();
    const list = Object.values(useDrift.getState().tracks);
    if (list.length) playTrack(list[Math.floor(Math.random() * list.length)].id);
  };

  const sectionHead = (title: string, right?: React.ReactNode) => (
    <div className="section-head"><h2>{title}</h2>{right}</div>
  );

  return (
    <div className="page drift-home">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, paddingBottom: 28, borderBottom: '1px solid var(--hairline)' }}>
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 style={{ marginTop: 6 }}>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
        <form role="search" autoComplete="off" style={{ flex: '0 1 340px' }} onSubmit={(e) => {
            // Hand off to the Search page exactly as if the query had been typed there (catalogue results, saved to recent searches).
            e.preventDefault();
            const v = query.trim();
            if (v) pushRecentSearch(v);
            navigate(v ? `/search?q=${encodeURIComponent(v)}` : '/search');
          }}>
          <label htmlFor="home-search" className="sr-only">Search</label>
          <input id="home-search" className="input" type="search" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="Search songs, artists, playlists…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
      </div>

      {/* Your go-tos */}
      <section className="section" aria-label="Your go-tos">
        {sectionHead('Your go-tos',
          playlists.length > 0 && (
            <button type="button" className={`pill sm ${editingPins ? 'primary' : ''}`} aria-pressed={editingPins} onClick={() => setEditingPins((e) => !e)}>
              {editingPins ? 'Done' : 'Edit pins'}
            </button>
          ))}
        <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>Pinned playlists first, then the ones you play most.</div>
        {goTos.length === 0 && !editingPins ? (
          <EmptyState title="Pin playlists you love and they'll live here"
            action={<button type="button" className="pill sm" onClick={() => setEditingPins(true)}><Icon name="pin" size={14} /> Pin a playlist</button>} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '12px 24px' }}>
            {goTos.map((p) => (
              <div key={p.id} className="row" style={{ gap: 14, padding: '6px 0', minWidth: 0 }}>
                <button type="button" onClick={() => playPlaylist(p.id)} disabled={!p.trackIds.length} aria-label={`Play ${p.name}`}
                  style={{ border: 'none', background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left', cursor: p.trackIds.length ? 'pointer' : 'default' }}>
                  <PlaylistCover playlist={p} tracks={tracks} size={64} radius="14px" />
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{p.pinned ? 'Pinned' : 'Played often'} · {p.trackIds.length} songs</div>
                  </div>
                </button>
                {editingPins
                  ? (p.pinned
                    ? <button type="button" className="icon-btn sm" onClick={() => togglePin(p.id)} aria-label={`Unpin ${p.name}`} style={{ color: 'var(--danger)' }}><Icon name="close" size={16} /></button>
                    : <button type="button" className="icon-btn sm" onClick={() => togglePin(p.id)} aria-label={`Pin ${p.name}`} title="Pin" style={{ color: 'var(--text-muted)' }}><Icon name="pin" size={16} /></button>)
                  : (p.pinned ? <span style={{ color: 'var(--accent)' }}><Icon name="pin" size={16} label="Pinned" /></span> : null)}
              </div>
            ))}
            {editingPins && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center', minHeight: 76, padding: '0 14px', border: '1px dashed var(--border-strong)', borderRadius: 16, fontSize: 12 }} className="muted">
                + Pin a playlist
                <select value="" onChange={(e) => { if (e.target.value) togglePin(e.target.value); }} disabled={!unpinned.length}
                  style={{ minHeight: 36, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 10px', fontSize: 13 }}>
                  <option value="">{unpinned.length ? 'Choose a playlist…' : 'All playlists are pinned'}</option>
                  {unpinned.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
          </div>
        )}

      </section>

      {/* Jump into a playlist */}
      <section className="section" aria-label="Jump into a playlist">
        {sectionHead('Jump into a playlist', <Link to="/library" className="link">See all ›</Link>)}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 20 }}>
          {playlists.slice(0, 5).map((p) => (
            <button key={p.id} type="button" onClick={() => (p.trackIds.length ? playPlaylist(p.id) : navigate('/library'))} aria-label={p.trackIds.length ? `Play ${p.name}` : `Open ${p.name}`}
              style={{ border: 'none', background: 'transparent', padding: 0, display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left', cursor: 'pointer', minWidth: 0 }}>
              <PlaylistCover playlist={p} tracks={tracks} fill radius="var(--radius-card)" />
              <div className="truncate" style={{ fontSize: 13, fontWeight: 600, width: '100%' }}>{p.name}</div>
              <div className="muted" style={{ fontSize: 11 }}>{p.trackIds.length ? `${p.trackIds.length} songs` : 'Empty'}</div>
            </button>
          ))}
          {playlists.length < 5 && (
            <Link to="/library" className="muted" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '1 / 1', border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius-card)', textDecoration: 'none', fontSize: 13, fontWeight: 600 }}>
              + New playlist
            </Link>
          )}
        </div>
      </section>

      {/* Recently played */}
      <section className="section" aria-label="Recently played">
        {sectionHead('Recently played')}
        {recent.length === 0 ? (
          <EmptyState title="Nothing yet — press play on anything" />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 32px' }}>
            {recent.map((t) => (
              <button key={t.id} type="button" onClick={() => playTrack(t.id)} aria-label={`Play ${t.title}`}
                style={{ border: 'none', background: 'transparent', padding: '6px 0', display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, textAlign: 'left', cursor: 'pointer' }}>
                <TrackCover track={t} size={64} radius="14px" />
                <div style={{ minWidth: 0 }}>
                  <div className="truncate" style={{ fontSize: 15, fontWeight: 600 }}>{t.title}</div>
                  <div className="truncate muted" style={{ fontSize: 12 }}>{t.artist}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Start a Smart Flow / explainer */}
      {libraryEmpty ? (
        <section className="section" aria-label="What is Smart Flow">
          <h2>What is Smart Flow?</h2>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.6, marginTop: 8, maxWidth: 620 }}>
            Drift's way of keeping the music going. Start one song and Smart Flow follows it with songs that sound and feel similar, so you never have to build a queue.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32, marginTop: 24 }}>
            {[
              ['Play anything', 'Pick any song, search for one, or press Try it and Drift picks a starting point.'],
              ['Drift listens along', "It looks at the song's tempo, energy, mood and genre, plus how you listen."],
              ['Up next fills itself', 'Similar songs keep lining up. Add songs to a playlist and the flow leans towards them.'],
            ].map(([t, d], i) => (
              <div key={t} style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="head" style={{ fontSize: 28, color: 'var(--accent)' }}>{i + 1}</span>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{t}</div>
                <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>{d}</div>
              </div>
            ))}
          </div>
          <button type="button" className="pill primary" style={{ marginTop: 24 }} onClick={tryFlow}><Icon name="play" size={14} /> Try Smart Flow</button>
          <div className="faint" style={{ fontSize: 11, marginTop: 8 }}>Uses sample songs so you can see how it works.</div>
        </section>
      ) : (
        <section className="section" aria-label="Start a Smart Flow">
          {sectionHead(`Smart Flow · ${daySlot.label}`, <Link to="/search#moods" className="link">More moods ›</Link>)}
          <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>Moods picked for the time of day. Drift starts a song that fits and follows from there.</div>
          {moodNote && <div role="status" className="muted" style={{ fontSize: 13, marginBottom: 14 }}>{moodNote}</div>}
          {/* 4 per row while each tile can be ≥140px wide, then 3 / 2 on narrower screens. */}
          <div className="grid-tiles" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(max(140px, calc((100% - 60px) / 4)), 1fr))' }}>
            {moods.map((m) => (
              <div key={m.name} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ position: 'relative' }}>
                  <Cover hue={m.hue} label={m.name} fill radius="24px" />
                  <button type="button" className="icon-btn" onClick={() => playMood(m)} aria-label={`Start Smart Flow: ${m.name}`}
                    style={{ position: 'absolute', right: 12, bottom: 12, width: 44, height: 44, background: 'var(--accent)', color: 'var(--accent-text)' }}>
                    <Icon name="play" size={16} />
                  </button>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{m.name}</div>
                  <div className="muted truncate" style={{ fontSize: 12, marginTop: 2 }}>{m.note}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Your week */}
      <section className="section" aria-label="Your week">
        {sectionHead('Your week', week && <Link to="/stats" className="link">See all stats</Link>)}
        {week ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 20 }}>
            {week.map((w) => (
              <div key={w.label} style={{ paddingLeft: 14, borderLeft: '1px solid var(--border)', minWidth: 0 }}>
                <div className="head truncate" style={{ fontSize: 20 }}>{w.value}</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{w.label}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Listen for a bit and your week shows up here. Want your full history? <Link to="/import" className="link">Import it any time</Link>.
          </div>
        )}
      </section>
    </div>
  );
}
