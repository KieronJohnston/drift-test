import { spaceTogglesPlayback } from '../lib/keys';
import { Logo } from '../components/Logo';
// Full-screen Now Playing: big cover, Lyrics / Up next / Why this song tabs, full controls.
import { useEffect, useMemo, useRef } from 'react';
import { useLyrics, currentLineIndex } from '../lib/lyrics';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDrift, useCurrentTrack } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { TrackCover, formatMs, SourceBadge, Slider } from '../components/ui';
import { seekTo, skipNext } from '../player/engine';
import { useShallow } from 'zustand/react/shallow';

type Tab = 'lyrics' | 'queue' | 'why';
const TABS: { id: Tab; label: string }[] = [
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'queue', label: 'Up next' },
  { id: 'why', label: 'Why this song' },
];

function LyricsTab() {
  const t = useCurrentTrack();
  const { status, lyrics, retry } = useLyrics(t);
  const listRef = useRef<HTMLDivElement>(null);
  const lines = lyrics?.synced ?? null;
  // Re-render only when the sung line changes, not on every position tick.
  const idx = useDrift((s) => (lines ? currentLineIndex(lines, s.positionMs) : -1));

  // Keep the current line in view (centred) as the song plays.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-line="${idx}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [idx]);

  if (!t) return null;
  if (status === 'loading' || status === 'idle') return <div className="muted" style={{ fontSize: 14 }}>Looking for lyrics…</div>;
  if (status === 'error') return (
    <div className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
      Couldn't reach the lyrics service. <button type="button" className="pill sm" onClick={retry} style={{ marginLeft: 8 }}>Try again</button>
    </div>
  );
  if (status === 'none' || !lyrics) return <div className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>No lyrics found for this song yet.</div>;
  if (lyrics.instrumental && !lines && !lyrics.plain) return <div className="muted" style={{ fontSize: 14 }}>This one's instrumental.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 }}>
      {lines ? (
        <div ref={listRef} role="list" aria-label="Lyrics" style={{ maxHeight: '52vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 8, maskImage: 'linear-gradient(to bottom, transparent, #000 12%, #000 88%, transparent)' }}>
          <div style={{ minHeight: '18vh' }} aria-hidden />
          {lines.map((l, i) => {
            const active = i === idx;
            return (
              <button key={i} type="button" role="listitem" data-line={i} onClick={() => seekTo(l.timeMs)} aria-current={active ? 'true' : undefined}
                title={`Jump to ${formatMs(l.timeMs)}`}
                style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font-head)', lineHeight: 1.35,
                  fontSize: active ? 26 : 20, fontWeight: active ? 700 : 500, color: active ? 'var(--text)' : i < idx ? 'var(--text-faint)' : 'var(--text-muted)', transition: 'font-size 150ms ease, color 150ms ease' }}>
                {l.text || '♪'}
              </button>
            );
          })}
          <div style={{ minHeight: '18vh' }} aria-hidden />
        </div>
      ) : (
        <div style={{ maxHeight: '52vh', overflowY: 'auto', whiteSpace: 'pre-line', fontSize: 17, lineHeight: 1.8, color: 'var(--text-muted)' }}>{lyrics.plain}</div>
      )}
      <div className="faint" style={{ fontSize: 11 }}>{lyrics.attribution}{lines ? ' · synced · click a line to jump to it' : ' · not synced for this song'}</div>
    </div>
  );
}

function QueueTab() {
  const queue = useDrift((s) => s.queue);
  const tracks = useDrift((s) => s.tracks);
  const playFromQueue = useDrift((s) => s.playFromQueue);
  const fromPlName = useDrift((s) => s.playlists.find((p) => p.id === s.playingFromPlaylistId)?.name);
  if (!queue.length) return <div className="muted" style={{ fontSize: 14 }}>Nothing queued yet. Smart Flow fills this as you listen.</div>;
  const playlistItems = queue.map((q, i) => ({ q, i })).filter(({ q }) => q.from !== 'flow');
  const flowItems = queue.map((q, i) => ({ q, i })).filter(({ q }) => q.from === 'flow');
  const row = ({ q, i }: { q: (typeof queue)[number]; i: number }) => {
    const t = tracks[q.trackId];
    if (!t) return null;
    return (
      <button key={`${q.trackId}-${i}`} type="button" className="queue-row" onClick={() => playFromQueue(i)} title="Play now"
        style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '10px 8px', border: 'none', borderBottom: '1px solid var(--hairline)', borderRadius: 10, background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
        aria-label={`Play ${t.title} by ${t.artist} now`}>
        <TrackCover track={t} size={40} />
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="truncate" style={{ display: 'block', fontWeight: 600 }}>{t.title}</span>
          <span className="truncate muted" style={{ display: 'block', fontSize: 12 }}>{t.artist} · {q.reason}</span>
        </span>
        <span className="faint" style={{ fontSize: 12 }}>{formatMs(t.durationMs)}</span>
      </button>
    );
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <style>{'.queue-row:hover,.queue-row:focus-visible{background:var(--accent-soft)!important}'}</style>
      {playlistItems.length > 0 && (
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>{fromPlName ? `From ${fromPlName}` : 'Queued by you'}</div>
          {playlistItems.map(row)}
        </div>
      )}
      {flowItems.length > 0 && (
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Then Smart Flow</div>
          {flowItems.map(row)}
        </div>
      )}
    </div>
  );
}

function WhyTab() {
  const t = useCurrentTrack();
  const fromPlName = useDrift((s) => s.playlists.find((p) => p.id === s.playingFromPlaylistId)?.name);
  const plays = useDrift((s) => s.plays);
  const reason = useDrift((s) => s.currentReason);
  const count = useMemo(() => (t ? plays.filter((p) => p.trackId === t.id || (p.master_metadata_track_name === t.title && p.master_metadata_album_artist_name === t.artist)).length : 0), [plays, t]);
  if (!t) return null;
  const f = t.features;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 15, lineHeight: 1.7 }}>
        {reason && reason.startsWith('Smart Flow')
          ? <>Smart Flow picked this: <strong>{reason.replace(/^Smart Flow:\s*/, '')}</strong>, following the song before it.</>
          : fromPlName
          ? <>It's in your playlist <strong>{fromPlName}</strong>. After the playlist, Smart Flow keeps a similar tempo and mood.</>
          : <>You started this song. Smart Flow will follow it with songs that sound and feel similar, leaning towards songs you've added to playlists.</>}
      </div>
      <div className="row" style={{ gap: 20, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-muted)' }}>
        {f?.tempo != null && <span>{Math.round(f.tempo)} bpm</span>}
        {f?.energy != null && <span>Energy {Math.round(f.energy * 100)}%</span>}
        {f?.valence != null && <span>Mood {f.valence > 0.6 ? 'bright' : f.valence < 0.4 ? 'dark' : 'mellow'}</span>}
        {t.genres?.length ? <span>{t.genres.join(', ')}</span> : null}
        <span>Played {count}× by you</span>
      </div>
      <Link to={`/similar?seed=${encodeURIComponent(t.id)}`} className="link">See more songs like this ›</Link>
    </div>
  );
}

/** Time labels + seek slider: the only part of the page that re-renders on every position tick. */
function PositionRow({ dur }: { dur: number }) {
  const positionMs = useDrift((s) => s.positionMs);
  return (
    <div style={{ width: '100%', maxWidth: 720, display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', contain: 'layout style' }}>
      <span style={{ color: 'var(--text)' }}>{formatMs(positionMs)}</span>
      <Slider min={0} max={Math.max(1, dur)} value={Math.min(positionMs, dur)} onChange={seekTo} aria-label="Song position" style={{ flex: 1 }} />
      <span>-{formatMs(Math.max(0, dur - positionMs))}</span>
    </div>
  );
}

export default function NowPlayingPage() {
  const t = useCurrentTrack();
  const s = useDrift(useShallow((st) => ({
    shuffle: st.shuffle, toggleShuffle: st.toggleShuffle, prev: st.prev, togglePlay: st.togglePlay, isPlaying: st.isPlaying, repeat: st.repeat, cycleRepeat: st.cycleRepeat,
  })));
  const fromPlName = useDrift((st) => st.playlists.find((p) => p.id === st.playingFromPlaylistId)?.name);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') as Tab | null;
  const tab: Tab = rawTab && TABS.some((x) => x.id === rawTab) ? rawTab : 'lyrics';

  const exit = () => { if (window.history.length > 1) navigate(-1); else navigate('/'); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === 'Escape') { if (window.history.length > 1) navigate(-1); else navigate('/'); return; }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (spaceTogglesPlayback(e)) { e.preventDefault(); useDrift.getState().togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const dur = t?.durationMs ?? 0;

  return (
    <div className="drift-nowplaying" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', padding: '28px 56px 32px', background: 'var(--bg)' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row" style={{ gap: 10 }}>
          <Logo size={26} />
          <span className="head" style={{ fontWeight: 700, fontSize: 15 }}>Drift</span>
          {fromPlName && <span className="muted" style={{ fontSize: 12, marginLeft: 12 }}>Playing from {fromPlName}</span>}
        </div>
        <button type="button" className="pill sm" onClick={exit}><Icon name="shrink" size={16} /> Exit full screen</button>
      </div>

      {!t ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, textAlign: 'center' }}>
          <div style={{ width: 280, aspectRatio: '1 / 1', borderRadius: 40, border: '1px dashed var(--border-strong)' }} />
          <h1 style={{ fontSize: 26 }}>Nothing playing</h1>
          <div className="muted">Pick a vibe on Home or search for a song.</div>
          <div className="row" style={{ gap: 8 }}>
            <Link to="/" className="pill">Home</Link>
            <Link to="/search" className="pill primary">Search</Link>
          </div>
        </div>
      ) : (
        <>
          <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 72, padding: '32px 0' }}>
            <div style={{ flex: '0 1 480px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24, minWidth: 260 }}>
              <div style={{ width: '100%', maxWidth: 460 }}><TrackCover track={t} fill radius="40px" /></div>
              <div style={{ textAlign: 'center' }}>
                <h1 style={{ fontSize: 34 }}>{t.title}</h1>
                <div className="muted" style={{ fontSize: 16, marginTop: 8 }}><Link to={`/artist?name=${encodeURIComponent(t.artist)}`} style={{ color: 'inherit' }}>{t.artist}</Link> · {t.album}</div>
                <div className="row" style={{ justifyContent: 'center', gap: 6, marginTop: 10, fontSize: 12 }}>
                  <span className="muted">via</span><SourceBadge source={t.sources[0]} />
                </div>
              </div>
            </div>
            <div style={{ flex: '0 1 420px', minWidth: 280, display: 'flex', flexDirection: 'column', gap: 20, alignSelf: 'stretch', justifyContent: 'center' }}>
              <div role="tablist" aria-label="Side view" className="tabs">
                {TABS.map((x) => (
                  <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={`pill sm ${tab === x.id ? 'active' : ''}`}
                    onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', x.id); return n; }, { replace: true })}>
                    {x.label}
                  </button>
                ))}
              </div>
              <div role="tabpanel" style={{ maxHeight: 460, overflowY: 'auto' }}>
                {tab === 'lyrics' && <LyricsTab />}
                {tab === 'queue' && <QueueTab />}
                {tab === 'why' && <WhyTab />}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <PositionRow dur={dur} />
            <div className="row" style={{ gap: 14 }}>
              <button type="button" className={`icon-btn ${s.shuffle ? 'on' : ''}`} onClick={s.toggleShuffle} aria-label="Shuffle" aria-pressed={s.shuffle} style={{ width: 44, height: 44 }}><Icon name="shuffle" /></button>
              <button type="button" className="icon-btn" onClick={s.prev} aria-label="Previous" style={{ width: 44, height: 44 }}><Icon name="prev" /></button>
              <button type="button" className="icon-btn" onClick={s.togglePlay} aria-label={s.isPlaying ? 'Pause' : 'Play'} style={{ width: 60, height: 60, background: 'var(--accent)', color: 'var(--accent-text)' }}>
                <Icon name={s.isPlaying ? 'pause' : 'play'} size={22} />
              </button>
              <button type="button" className="icon-btn" onClick={skipNext} aria-label="Next" style={{ width: 44, height: 44 }}><Icon name="next" /></button>
              <button type="button" className={`icon-btn ${s.repeat !== 'off' ? 'on' : ''}`} onClick={s.cycleRepeat} aria-label={`Repeat: ${s.repeat}`} style={{ width: 44, height: 44 }}>
                <Icon name="repeat" />{s.repeat === 'one' && <span style={{ fontSize: 9, fontWeight: 700, marginLeft: -4 }}>1</span>}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
