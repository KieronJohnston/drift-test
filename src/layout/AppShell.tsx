// App frame: collapsible sidebar, page content, right Now Playing panel, bottom player bar.
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useDrift, useCurrentTrack } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { Cover, SourceBadge, TrackCover, formatMs, AddToPlaylist } from '../components/ui';
import { seekTo, skipNext, playbackModeFor, activeSource } from '../player/engine';
import { YouTubePanel } from '../components/YouTubePanel';
import { useLyrics, currentLineIndex } from '../lib/lyrics';
import * as spotifyPlayer from '../player/spotifyPlayer';

const NAV = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/library', label: 'Your Library', icon: 'library' },
  { to: '/stats', label: 'Your Stats', icon: 'stats' },
  { to: '/similar', label: 'Similar Songs', icon: 'similar' },
  { to: '/import', label: 'Import & Connect', icon: 'import' },
];

function Sidebar() {
  const collapsed = useDrift((s) => s.navCollapsed);
  const toggleNav = useDrift((s) => s.toggleNav);
  const linkStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => collapsed
    ? { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 12, textDecoration: 'none', color: isActive ? 'var(--accent)' : 'var(--text-muted)', background: isActive ? 'var(--accent-soft)' : 'transparent' }
    : { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', textDecoration: 'none', fontSize: 14, color: isActive ? 'var(--accent)' : 'var(--text-muted)', fontWeight: isActive ? 600 : 400 };
  return (
    <nav aria-label="Main" style={{ width: collapsed ? 'var(--sidebar-w-collapsed)' : 'var(--sidebar-w)', flex: 'none', borderRight: '1px solid var(--hairline)', padding: collapsed ? '28px 0' : '32px 28px', display: 'flex', flexDirection: 'column', alignItems: collapsed ? 'center' : 'stretch', gap: 4, transition: 'width 180ms ease', overflow: 'hidden' }}>
      <div style={{ display: 'flex', flexDirection: collapsed ? 'column' : 'row', alignItems: 'center', gap: collapsed ? 14 : 10, marginBottom: collapsed ? 20 : 28 }}>
        <div aria-hidden style={{ width: 30, height: 30, flex: 'none', borderRadius: 999, border: '2px solid var(--accent)' }} />
        {!collapsed && <span className="head" style={{ fontWeight: 700, fontSize: 17 }}>Drift</span>}
        <button type="button" className="icon-btn sm" onClick={toggleNav} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} style={{ marginLeft: collapsed ? 0 : 'auto', color: 'var(--text-muted)' }}>
          <Icon name="sidebar" />
        </button>
      </div>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} style={linkStyle} aria-label={collapsed ? n.label : undefined} title={collapsed ? n.label : undefined}>
          <Icon name={n.icon} />{!collapsed && <span>{n.label}</span>}
        </NavLink>
      ))}
      <div style={{ marginTop: 'auto' }} />
      <NavLink to="/settings" style={linkStyle} aria-label={collapsed ? 'Settings' : undefined} title={collapsed ? 'Settings' : undefined}>
        <Icon name="settings" />{!collapsed && <span>Settings</span>}
      </NavLink>
    </nav>
  );
}

function LyricsPreview() {
  const t = useCurrentTrack();
  const positionMs = useDrift((s) => s.positionMs);
  const { status, lyrics } = useLyrics(t);
  if (status === 'loading' || status === 'idle') return <div className="faint" style={{ fontSize: 13 }}>Looking for lyrics…</div>;
  if (!lyrics || status !== 'found') return <div className="faint" style={{ fontSize: 13 }}>No lyrics found for this song.</div>;
  const lines = lyrics.synced;
  if (!lines) {
    const first = (lyrics.plain ?? '').split('\n').filter(Boolean).slice(0, 3);
    return <div className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>{first.map((l, i) => <div key={i} className="truncate">{l}</div>)}</div>;
  }
  const idx = currentLineIndex(lines, positionMs);
  const show = [idx - 1, idx, idx + 1].map((i) => (i >= 0 && i < lines.length ? lines[i] : null));
  return (
    <div aria-live="off">
      {show.map((l, i) => (
        <div key={i} className="truncate" style={i === 1
          ? { fontSize: 15, fontWeight: 600, lineHeight: 1.7, color: 'var(--text)' }
          : { fontSize: 13, lineHeight: 1.7, color: i === 0 ? 'var(--text-faint)' : 'var(--text-muted)' }}>
          {l ? (l.text || '♪') : '\u00a0'}
        </div>
      ))}
      <div className="faint" style={{ fontSize: 10, marginTop: 4 }}>{lyrics.attribution}</div>
    </div>
  );
}

function NowPlayingPanel() {
  const t = useCurrentTrack();
  const queue = useDrift((s) => s.queue);
  const tracks = useDrift((s) => s.tracks);
  const setPanelOpen = useDrift((s) => s.setPanelOpen);
  const fromPl = useDrift((s) => s.playlists.find((p) => p.id === s.playingFromPlaylistId));
  return (
    <aside aria-label="Now playing" style={{ width: 'var(--panel-w)', flex: 'none', borderLeft: '1px solid var(--hairline)', padding: '28px 24px 32px', display: 'flex', flexDirection: 'column', gap: 18, overflowY: 'auto' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ fontSize: 14 }}>Now playing</h2>
        <div className="row" style={{ gap: 8 }}>
          <Link to="/now-playing" className="icon-btn outline sm" aria-label="Full screen" title="Full screen"><Icon name="expand" size={16} /></Link>
          <button type="button" className="icon-btn outline sm" onClick={() => setPanelOpen(false)} aria-label="Hide Now Playing panel" title="Hide panel"><Icon name="close" size={16} /></button>
        </div>
      </div>
      {!t ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 'var(--radius-art)', border: '1px dashed var(--border-strong)' }} />
          <div style={{ fontWeight: 600 }}>Nothing playing</div>
          <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>Pick a vibe on Home or <Link to="/search" className="link">search for a song</Link>.</div>
        </div>
      ) : (
        <>
          <TrackCover track={t} fill radius="var(--radius-art)" />
          <div>
            <div className="head" style={{ fontSize: 18, fontWeight: 700 }}>{t.title}</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{t.artist} · {t.album}</div>
            <div className="row muted" style={{ gap: 6, fontSize: 11, marginTop: 8 }}>
              {fromPl ? <>From {fromPl.name} via</> : <>Playing via</>} <SourceBadge source={activeSource(t) ?? t.sources[0]} />
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <AddToPlaylist trackId={t.id} />
            <Link to={`/similar?seed=${encodeURIComponent(t.id)}`} className="pill sm">Find similar</Link>
          </div>
          <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--hairline)' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="eyebrow">Lyrics</span>
              <Link to="/now-playing?tab=lyrics" className="link" style={{ fontSize: 12 }}>Full lyrics ›</Link>
            </div>
            <LyricsPreview />
          </div>
          <div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="eyebrow">Up next</span>
              <Link to="/now-playing?tab=queue" className="link" style={{ fontSize: 12 }}>Open queue</Link>
            </div>
            {queue.slice(0, 5).map((q, i) => {
              const qt = tracks[q.trackId];
              if (!qt) return null;
              return (
                <div key={`${q.trackId}-${i}`} className="row" style={{ gap: 10, padding: '8px 0', borderBottom: '1px solid var(--hairline)' }}>
                  <TrackCover track={qt} size={32} />
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{qt.title}</div>
                    <div className="truncate muted" style={{ fontSize: 11 }}>{qt.artist} · {q.reason}</div>
                  </div>
                </div>
              );
            })}
            {!queue.length && <div className="muted" style={{ fontSize: 12 }}>Smart Flow will fill this as you listen.</div>}
          </div>
        </>
      )}
    </aside>
  );
}

function useSpotifyError(): string | null {
  const [err, setErr] = useState<string | null>(spotifyPlayer.lastError?.message ?? null);
  useEffect(() => spotifyPlayer.onError((e) => setErr(e.message)), []);
  return err;
}

function PlayerBar() {
  const spotifyErr = useSpotifyError();
  const t = useCurrentTrack();
  const s = useDrift();
  const collapsed = s.navCollapsed;
  const mode = playbackModeFor(t);
  const dur = t?.durationMs ?? 0;
  const pct = dur ? Math.min(100, (s.positionMs / dur) * 100) : 0;
  return (
    <footer aria-label="Player" style={{ display: 'flex', borderTop: '1px solid var(--hairline)', minHeight: 76 }}>
      <div style={{ width: collapsed ? 'var(--sidebar-w-collapsed)' : 'var(--sidebar-w)', flex: 'none', borderRight: '1px solid var(--hairline)', padding: collapsed ? '14px 0' : '14px 20px', display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', gap: 10, minWidth: 0, transition: 'width 180ms ease' }}>
        {t ? <TrackCover track={t} size={40} /> : <Cover hue={220} size={40} />}
        {!collapsed && (
          <button type="button" onClick={() => s.setPanelOpen(!s.panelOpen)} aria-label="Show or hide Now Playing panel" style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer', minWidth: 0 }}>
            <div className="truncate" style={{ fontWeight: 600, fontSize: 13 }}>{t?.title ?? 'Nothing playing'}</div>
            <div className="truncate muted" style={{ fontSize: 11 }}>{t?.artist ?? 'Pick something to play'}</div>
          </button>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: '10px 24px', display: 'flex', alignItems: 'center', gap: 24 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className={`icon-btn ${s.shuffle ? 'on' : ''}`} onClick={s.toggleShuffle} aria-label="Shuffle" aria-pressed={s.shuffle} title="Shuffle"><Icon name="shuffle" /></button>
            <button type="button" className="icon-btn" onClick={s.prev} aria-label="Previous" title="Previous"><Icon name="prev" /></button>
            <button type="button" className="icon-btn" onClick={s.togglePlay} disabled={!t} aria-label={s.isPlaying ? 'Pause' : 'Play'} style={{ width: 48, height: 48, background: 'var(--accent)', color: 'var(--accent-text)' }}>
              <Icon name={s.isPlaying ? 'pause' : 'play'} />
            </button>
            <button type="button" className="icon-btn" onClick={skipNext} aria-label="Next" title="Next"><Icon name="next" /></button>
            <button type="button" className={`icon-btn ${s.repeat !== 'off' ? 'on' : ''}`} onClick={s.cycleRepeat} aria-label={`Repeat: ${s.repeat}`} title={`Repeat: ${s.repeat}`}>
              <Icon name="repeat" />{s.repeat === 'one' && <span style={{ fontSize: 9, fontWeight: 700, marginLeft: -4 }}>1</span>}
            </button>
          </div>
          <div style={{ width: '100%', maxWidth: 560, display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ color: 'var(--text)' }}>{formatMs(s.positionMs)}</span>
            <input type="range" min={0} max={Math.max(1, dur)} value={Math.min(s.positionMs, dur)} onChange={(e) => seekTo(Number(e.target.value))} aria-label="Song position" disabled={!t}
              style={{ flex: 1, background: `linear-gradient(to right, var(--accent) ${pct}%, var(--track) ${pct}%)` }} className="seek" />
            <span>-{formatMs(Math.max(0, dur - s.positionMs))}</span>
          </div>
          {t && mode === 'preview' && <div className="faint" style={{ fontSize: 10 }}>Preview mode: {activeSource(t) === 'youtube' ? 'YouTube' : 'Spotify'} playback turns on once connected</div>}
          {t && mode === 'spotify' && spotifyErr && <div style={{ fontSize: 10, color: 'var(--danger)' }}>{spotifyErr}</div>}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className={`icon-btn ${s.panelOpen ? 'on' : ''}`} onClick={() => s.setPanelOpen(!s.panelOpen)} aria-label="Now Playing panel" aria-pressed={s.panelOpen} title="Now Playing panel"><Icon name="panel" /></button>
          <Icon name="volume" className="muted" />
          <input type="range" min={0} max={1} step={0.01} value={s.volume} onChange={(e) => s.setVolume(Number(e.target.value))} aria-label="Volume" style={{ width: 100 }} />
        </div>
      </div>
    </footer>
  );
}

export function useThemeSync() {
  const accent = useDrift((s) => s.settings.accent);
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = accent === 'white' ? 'light' : 'dark';
    el.dataset.accent = accent;
  }, [accent]);
}

export function AppShell() {
  const panelOpen = useDrift((s) => s.panelOpen);
  const loc = useLocation();
  const navigate = useNavigate();
  const onboarded = useDrift((s) => s.settings.hasOnboarded);
  useEffect(() => {
    if (!onboarded && loc.pathname === '/') navigate('/welcome', { replace: true });
  }, [onboarded, loc.pathname, navigate]);
  // Keyboard shortcuts: space = play/pause, shift+arrows = prev/next (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const s = useDrift.getState();
      if (e.code === 'Space') { e.preventDefault(); s.togglePlay(); }
      if (e.shiftKey && e.key === 'ArrowRight') skipNext();
      if (e.shiftKey && e.key === 'ArrowLeft') s.prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <Sidebar />
        <main style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
          <Outlet />
        </main>
        {panelOpen && <NowPlayingPanel />}
      </div>
      <PlayerBar />
      <YouTubePanel />
    </div>
  );
}
