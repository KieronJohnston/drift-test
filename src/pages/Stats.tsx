// Your Stats: full dashboard (design B3).
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import type { Play, TimeRange } from '../types';
import { computeStats, DAY_NAMES, DAY_NAMES_LONG, formatHour, type RankedItem, type Trend } from '../lib/stats';
import { Cover, TrackCover, formatCount } from '../components/ui';
import { Icon } from '../components/Icon';

const RANGES: { id: TimeRange; label: string }[] = [
  { id: '4w', label: '4 weeks' },
  { id: '6m', label: '6 months' },
  { id: 'all', label: 'Lifetime' },
];
const RANGE_PHRASE: Record<TimeRange, string> = { '4w': 'in the last 4 weeks', '6m': 'in the last 6 months', all: 'all time' };
const PREV_PHRASE: Record<TimeRange, string> = { '4w': 'the 4 weeks before', '6m': 'the 6 months before', all: '' };

function TrendMark({ trend }: { trend: Trend }) {
  const map: Record<Trend, { text: string; label: string; color: string }> = {
    up: { text: '▲', label: 'Moved up', color: 'var(--accent)' },
    down: { text: '▼', label: 'Moved down', color: 'var(--text-muted)' },
    same: { text: '–', label: 'No change', color: 'var(--text-faint)' },
    new: { text: 'NEW', label: 'New entry', color: 'var(--accent)' },
  };
  const m = map[trend];
  return <span role="img" aria-label={m.label} title={m.label} style={{ fontSize: 11, fontWeight: 700, color: m.color, flex: 'none' }}>{m.text}</span>;
}

const PREVIEW = 6;
const PAGE = 48;

function TopRow({ title, items, round, onPlay }: { title: string; items: RankedItem[]; round?: boolean; onPlay?: (it: RankedItem) => void }) {
  // Shows the top 6; "See all" opens the full list (48 at a time so huge histories stay quick).
  const [limit, setLimit] = useState(PREVIEW);
  const expanded = limit > PREVIEW;
  const visible = items.slice(0, limit);
  const ref = useRef<HTMLElement>(null);
  const collapse = () => {
    setLimit(PREVIEW);
    const el = ref.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  return (
    <section ref={ref} className="section" aria-label={title}>
      <div className="section-head">
        <h2>{title}</h2>
        {items.length > PREVIEW && (
          <button type="button" className="link" onClick={() => (expanded ? collapse() : setLimit(PAGE))}
            style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontSize: 13 }}>
            {expanded ? 'Show less' : `See all ${formatCount(items.length)}`}
          </button>
        )}
      </div>
      {items.length === 0 ? <div className="muted" style={{ fontSize: 13 }}>Nothing yet for this period.</div> : (
        <>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${visible.length >= PREVIEW ? 'auto-fit' : 'auto-fill'}, minmax(130px, 1fr))`, gap: 20 }}>
          {visible.map((it) => {
            const body = (
              <>
                <Cover hue={it.hue} label={it.name} fill round={round} radius="var(--radius-card)" src={it.art} />
                <div className="row" style={{ gap: 6, marginTop: 8 }}>
                  <span className="truncate" style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{it.rank}. {it.name}</span>
                  <TrendMark trend={it.trend} />
                </div>
                {it.sub && <div className="truncate muted" style={{ fontSize: 12 }}>{it.sub}</div>}
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{formatCount(it.minutes)} min · {formatCount(it.streams)} {it.streams === 1 ? 'stream' : 'streams'}</div>
              </>
            );
            return onPlay && it.trackId ? (
              <button key={it.key} type="button" onClick={() => onPlay(it)} aria-label={`Play ${it.name}`} style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer', minWidth: 0, color: 'inherit' }}>{body}</button>
            ) : <div key={it.key} style={{ minWidth: 0 }}>{body}</div>;
          })}
        </div>
        {expanded && (
          <div className="row" style={{ gap: 10, justifyContent: 'center', marginTop: 20 }}>
            {items.length > limit && (
              <button type="button" className="pill sm" onClick={() => setLimit((l) => l + PAGE)}>
                Show more ({formatCount(items.length - limit)} left)
              </button>
            )}
            <button type="button" className="pill sm" onClick={collapse}>Show less</button>
          </div>
        )}
        </>
      )}
    </section>
  );
}

function timeAgo(ts: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(ts)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** Your latest six listens in Drift, newest first. The same song played back to back is one card with a count. */
function RecentlyPlayed({ plays }: { plays: Play[] }) {
  const tracks = useDrift((s) => s.tracks);
  const playTrack = useDrift((s) => s.playTrack);
  const recent = useMemo(() => {
    const out: { play: Play; times: number; ms: number }[] = [];
    const now = Date.now();
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      // Only what you actually played in Drift (imported and sample history have their own dates).
      if (!p.drift || !p.master_metadata_track_name || Date.parse(p.ts) > now) continue;
      const last = out[out.length - 1];
      const same = last && (last.play.trackId ? last.play.trackId === p.trackId : last.play.master_metadata_track_name === p.master_metadata_track_name);
      if (same) { last.times++; last.ms += p.ms_played; continue; }
      if (out.length === 6) break;
      out.push({ play: p, times: 1, ms: p.ms_played });
    }
    return out;
  }, [plays]);
  return (
    <section className="section" aria-label="Recently played">
      <div className="section-head"><h2>Recently played</h2><span className="muted" style={{ fontSize: 12 }}>Latest in Drift</span></div>
      {recent.length === 0 ? <div className="muted" style={{ fontSize: 13 }}>Songs you play in Drift show up here once they count as a play.</div> : (
        <div className="recent-grid">
          {recent.map(({ play: p, times, ms }) => {
            const t = p.trackId ? tracks[p.trackId] : undefined;
            const mins = Math.max(1, Math.round(ms / 60000));
            const body = (
              <>
                <div className="recent-art">
                  {t ? <TrackCover track={t} size={64} radius="12px" /> : <Cover label={p.master_metadata_track_name ?? ''} size={64} radius="12px" />}
                  {t && <span className="recent-play" aria-hidden><Icon name="play" size={14} /></span>}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="truncate" style={{ fontSize: 14, fontWeight: 600 }}>{p.master_metadata_track_name}</div>
                  <div className="truncate muted" style={{ fontSize: 12, marginTop: 2 }}>{p.master_metadata_album_artist_name ?? 'Unknown artist'}</div>
                  <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    <span className="recent-chip">{timeAgo(p.ts)}</span>
                    <span className="recent-chip">{mins} min</span>
                    {times > 1 && <span className="recent-chip accent">×{times}</span>}
                  </div>
                </div>
              </>
            );
            const key = `${p.ts}|${p.trackId ?? p.master_metadata_track_name}`;
            return t ? (
              <button key={key} type="button" className="recent-card" onClick={() => playTrack(t.id)} aria-label={`Play ${t.title}${times > 1 ? `, played ${times} times` : ''}`}>{body}</button>
            ) : <div key={key} className="recent-card">{body}</div>;
          })}
        </div>
      )}
    </section>
  );
}

function EmptyStats() {
  const loadSample = useDrift((s) => s.loadSample);
  return (
    <div className="page" style={{ maxWidth: 880 }}>
      <h1>Your Stats</h1>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, alignItems: 'center', padding: '40px 0' }}>
        <div aria-hidden style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 140 }}>
          {[40, 90, 60, 120, 75].map((h, i) => <div key={i} style={{ width: 22, height: h, borderRadius: 8, background: 'var(--accent)', opacity: 0.15 + i * 0.12 }} />)}
          <div style={{ width: 70, height: 70, borderRadius: 999, border: '10px solid var(--accent-soft)', marginLeft: 16, alignSelf: 'center' }} />
        </div>
        <div style={{ flex: '1 1 320px' }}>
          <div className="head" style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.3 }}>Your stats start the moment you press play</div>
          <div className="eyebrow" style={{ marginTop: 20 }}>What you'll see here</div>
          <ul className="muted" style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.8, fontSize: 14 }}>
            <li>Your top artists, tracks and albums</li>
            <li>Your genre mix</li>
            <li>When you listen, by day and hour</li>
            <li>Habits like streaks and skip rate</li>
          </ul>
        </div>
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <Link to="/" className="pill">Keep listening — stats fill in on their own</Link>
        <Link to="/import" className="pill">Already have Spotify history? Import it</Link>
      </div>
      <button type="button" onClick={loadSample} className="link" style={{ marginTop: 20, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }}>Explore with sample data</button>
    </div>
  );
}

export default function StatsPage() {
  const plays = useDrift((s) => s.plays);
  const tracks = useDrift((s) => s.tracks);
  const countAfter = useDrift((s) => s.settings.countPlayAfterSec);
  const usingSample = useDrift((s) => s.usingSample);
  const displayName = useDrift((s) => s.settings.displayName.trim());
  const statsTitle = displayName ? `${displayName.split(/\s+/)[0]}'s stats` : 'Your Stats';
  const playTrack = useDrift((s) => s.playTrack);
  const clearSample = useDrift((s) => s.clearSample);
  const [range, setRange] = useState<TimeRange>('4w');
  const hasOther = useMemo(() => plays.some((p) => !p.drift), [plays]);
  const driftCount = useMemo(() => plays.reduce((n, p) => n + (p.drift ? 1 : 0), 0), [plays]);
  // With sample data or a big imported history, your Drift listening can be drowned out, so offer a Drift-only view.
  const [source, setSource] = useState<'all' | 'drift'>(() => (useDrift.getState().usingSample ? 'drift' : 'all'));
  const shown = useMemo(() => (source === 'drift' ? plays.filter((p) => p.drift) : plays), [plays, source]);

  const hasImported = useMemo(() => plays.some((p) => !p.drift), [plays]);
  const stats = useMemo(() => computeStats(shown, range, { countPlayAfterMs: countAfter * 1000, tracks }), [shown, range, countAfter, tracks]);

  if (!plays.length) return <EmptyStats />;

  const maxCell = Math.max(1, ...stats.heatmap.flat());
  const { totals, habits } = stats;
  const subtitle = source === 'drift' ? 'From your Drift listening only' : usingSample ? 'Your Drift listening plus sample data' : hasImported ? 'From your Spotify history and Drift listening' : 'From your Drift listening';

  return (
    <div className="page drift-stats">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1>{statsTitle}</h1>
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>{subtitle}</div>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        {hasOther && (
          <div role="tablist" aria-label="Which listening" className="tabs" style={{ padding: 4, border: '1px solid var(--border)', borderRadius: 999 }}>
            {([['all', usingSample ? 'Everything' : 'All history'], ['drift', 'Drift only']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={source === id} onClick={() => setSource(id)}
                className={`pill sm ${source === id ? 'primary' : ''}`} style={source === id ? undefined : { border: 'none' }}>{label}</button>
            ))}
          </div>
        )}
        <div role="tablist" aria-label="Time range" className="tabs" style={{ padding: 4, border: '1px solid var(--border)', borderRadius: 999 }}>
          {RANGES.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={range === r.id} onClick={() => setRange(r.id)}
              className={`pill sm ${range === r.id ? 'primary' : ''}`} style={range === r.id ? undefined : { border: 'none' }}>{r.label}</button>
          ))}
        </div>
        </div>
      </div>

      {usingSample && (
        <div role="status" className="row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 20, padding: '12px 16px', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)' }}>
          <span style={{ fontSize: 13, flex: 1 }}>Sample data is still loaded, so made-up plays are mixed in with yours. {driftCount ? `You have ${driftCount} real play${driftCount === 1 ? '' : 's'} in Drift.` : ''}</span>
          <button type="button" className="pill sm" onClick={() => { clearSample(); setSource('all'); }}>Remove sample data</button>
        </div>
      )}

      <section className="section" aria-label="Summary" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 48 }}>
        <div style={{ flex: '1 1 300px' }}>
          <div className="head" style={{ fontSize: 64, fontWeight: 700, lineHeight: 1, color: 'var(--accent)' }}>{totals.minutes.toLocaleString()}</div>
          <div className="muted" style={{ fontSize: 14, marginTop: 10 }}>
            minutes listened {RANGE_PHRASE[range]}
            {stats.comparison != null && <> · {stats.comparison >= 0 ? '+' : ''}{stats.comparison}% vs {PREV_PHRASE[range]}</>}
          </div>
        </div>
        <div style={{ flex: '2 1 420px', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 20 }}>
          {([['streams', totals.streams], ['tracks', totals.tracks], ['artists', totals.artists], ['albums', totals.albums]] as const).map(([label, v]) => (
            <div key={label} style={{ paddingLeft: 16, borderLeft: '1px solid var(--border)' }}>
              <div className="head" style={{ fontSize: 24, fontWeight: 700 }}>{formatCount(v)}</div>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="section" aria-label="Genre mix">
        <div className="section-head"><h2>Genre mix</h2></div>
        {stats.genreMix.length === 0 ? <div className="muted" style={{ fontSize: 13 }}>Genres appear once songs have genre tags (from Spotify or Last.fm).</div> : (
          <>
            <div role="img" aria-label={`Genre mix: ${stats.genreMix.map((g) => `${g.genre} ${Math.round(g.share * 100)}%`).join(', ')}`} style={{ display: 'flex', height: 14, borderRadius: 999, overflow: 'hidden', gap: 3 }}>
              {stats.genreMix.map((g, i) => <div key={g.genre} style={{ flex: `${g.share} 1 0`, background: 'var(--accent)', opacity: 1 - i * 0.13 }} />)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', marginTop: 14 }}>
              {stats.genreMix.map((g, i) => (
                <div key={g.genre} className="row" style={{ gap: 8, fontSize: 13 }}>
                  <span aria-hidden style={{ width: 10, height: 10, borderRadius: 999, background: 'var(--accent)', opacity: 1 - i * 0.13 }} />
                  <span style={{ textTransform: 'capitalize' }}>{g.genre}</span> <span className="muted">{Math.round(g.share * 100)}%</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <TopRow title="Top artists" items={stats.topArtists} round />
      <TopRow title="Top tracks" items={stats.topTracks} onPlay={(it) => it.trackId && playTrack(it.trackId)} />
      <TopRow title="Top albums" items={stats.topAlbums} />

      <RecentlyPlayed plays={plays} />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 48, padding: '28px 0' }}>
        <section aria-label="When you listen" style={{ flex: '3 1 480px', minWidth: 0 }}>
          <div className="section-head"><h2>When you listen</h2><span className="muted" style={{ fontSize: 12 }}>Day × hour · darker = more minutes</span></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {stats.heatmap.map((row, d) => (
              <div key={d} className="row" style={{ gap: 10 }}>
                <span className="muted" style={{ width: 32, fontSize: 11 }}>{DAY_NAMES[d]}</span>
                <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(24, minmax(0, 1fr))', gap: 4 }}>
                  {row.map((m, h) => (
                    <div key={h} title={`${DAY_NAMES_LONG[d]}, ${formatHour(h)}: ${Math.round(m)} min`}
                      style={{ height: 18, borderRadius: 4, background: 'var(--accent)', opacity: 0.08 + (m / maxCell) * 0.92 }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="muted" style={{ display: 'flex', justifyContent: 'space-between', paddingLeft: 42, fontSize: 11, marginTop: 8 }}>
            <span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span>
          </div>
          <div className="faint" style={{ fontSize: 11, marginTop: 12 }}>Weeks run Monday to Sunday · times in your device's time zone</div>
        </section>
        <section aria-label="Habits" style={{ flex: '1 1 240px', minWidth: 0 }}>
          <div className="section-head"><h2>Habits</h2></div>
          {([
            ['Streams per day', String(habits.streamsPerDay)],
            ['Minutes per day', String(habits.minutesPerDay)],
            ['Peak hour', habits.peakHour == null ? '—' : formatHour(habits.peakHour)],
            ['Busiest day', habits.busiestDay == null ? '—' : DAY_NAMES_LONG[habits.busiestDay]],
            ['Skip rate', `${Math.round(habits.skipRate * 100)}%`],
            ['Listening streak', `${habits.streakDays} day${habits.streakDays === 1 ? '' : 's'}`],
          ] as const).map(([label, value]) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '12px 0', borderBottom: '1px solid var(--hairline)' }}>
              <span className="muted" style={{ fontSize: 13 }}>{label}</span>
              <span className="head" style={{ fontSize: 16, fontWeight: 700 }}>{value}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
