// App frame: collapsible sidebar, page content, right Now Playing panel, bottom player bar.
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useDrift, useCurrentTrack } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { Cover, SourceBadge, TrackCover, formatMs, AddToPlaylist, Slider } from '../components/ui';
import { seekTo, skipNext, playbackModeFor, activeSource } from '../player/engine';
import { spaceTogglesPlayback } from '../lib/keys';
import { Logo, logoMarkup } from '../components/Logo';
import { useLyrics, currentLineIndex } from '../lib/lyrics';
import * as spotifyPlayer from '../player/spotifyPlayer';
import { PageTransition } from '../designs/PageTransition';
import { NavArrows } from '../components/NavArrows';
import { Tour } from '../components/Tour';
import { useDesign } from '../designs/DesignHost';
import { useShallow } from 'zustand/react/shallow';

const NAV = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/library', label: 'Your Library', icon: 'library' },
  { to: '/stats', label: 'Your Stats', icon: 'stats' },
  { to: '/similar', label: 'Similar Songs', icon: 'similar' },
  { to: '/import', label: 'Import & Connect', icon: 'import' },
];

/** True while the window matches a media query (updates on resize). */
function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}
/** Below 1200px the Now Playing panel slides over the page instead of squeezing it. */
const useOverlayPanel = () => useMediaQuery('(max-width: 1199px)');
/** The sidebar shows icons only when you collapse it, or automatically on narrow windows (below 960px). */
function useNavCollapsed(): boolean {
  const chosen = useDrift((s) => s.navCollapsed);
  const narrow = useMediaQuery('(max-width: 959px)');
  return chosen || narrow;
}

function Sidebar() {
  const collapsed = useNavCollapsed();
  const toggleNav = useDrift((s) => s.toggleNav);
  const linkStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => collapsed
    ? { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 12, textDecoration: 'none', color: isActive ? 'var(--accent)' : 'var(--text-muted)', background: isActive ? 'var(--accent-soft)' : 'transparent' }
    : { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', textDecoration: 'none', fontSize: 14, color: isActive ? 'var(--accent)' : 'var(--text-muted)', fontWeight: isActive ? 600 : 400 };
  return (
    <nav aria-label="Main" className="drift-sidebar" style={{ width: collapsed ? 'var(--sidebar-w-collapsed)' : 'var(--sidebar-w)', flex: 'none', borderRight: '1px solid var(--hairline)', padding: collapsed ? '28px 0' : '32px 28px', display: 'flex', flexDirection: 'column', alignItems: collapsed ? 'center' : 'stretch', gap: 4, transition: 'width 180ms ease', overflow: 'hidden' }}>
      <div className="drift-brand" style={{ display: 'flex', flexDirection: collapsed ? 'column' : 'row', alignItems: 'center', gap: collapsed ? 14 : 10, marginBottom: collapsed ? 20 : 28 }}>
        <Logo size={30} />
        {!collapsed && <span className="head" style={{ fontWeight: 700, fontSize: 17 }}>Drift</span>}
        <button type="button" className="icon-btn sm" onClick={toggleNav} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} style={{ marginLeft: collapsed ? 0 : 'auto', color: 'var(--text-muted)' }}>
          <Icon name="sidebar" />
        </button>
      </div>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className="drift-nav-link" style={linkStyle} aria-label={collapsed ? n.label : undefined} title={collapsed ? n.label : undefined}>
          <Icon name={n.icon} />{!collapsed && <span>{n.label}</span>}
        </NavLink>
      ))}
      <div style={{ marginTop: 'auto' }} />
      <NavLink to="/account" style={linkStyle} aria-label={collapsed ? 'Account' : undefined} title={collapsed ? 'Account' : undefined}>
        <Icon name="user" />{!collapsed && <span>Account</span>}
      </NavLink>
      <NavLink to="/settings" style={linkStyle} aria-label={collapsed ? 'Settings' : undefined} title={collapsed ? 'Settings' : undefined}>
        <Icon name="settings" />{!collapsed && <span>Settings</span>}
      </NavLink>
    </nav>
  );
}

/** Shared styles for the side-panel lyrics (kept in one place so designs can restyle by class). */
const LYRICS_CSS = `
.lyr-block{background:rgba(0,0,0,.24);border-radius:14px;padding:12px 14px 10px;margin:0 -6px}
[data-theme="light"] .lyr-block{background:var(--bg-raised)}
.lyr-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.lyr-label{display:inline-flex;align-items:center;gap:6px}
.lyr-lines{display:flex;flex-direction:column;gap:5px;min-height:0}
.lyr-line{font-size:15px;line-height:1.45;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lyr-line.past{color:var(--text-faint)}
.lyr-line.cur{font-size:19.5px;font-weight:700;line-height:1.35;color:var(--text);white-space:normal;overflow-wrap:anywhere;animation:lyr-in 340ms cubic-bezier(.2,.8,.2,1) both}
.lyr-plain .lyr-line{font-size:16px;color:var(--text)}
.lyr-intro{display:inline-flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:var(--accent)}
.lyr-dots span{display:inline-block;animation:lyr-dot 1.2s ease-in-out infinite}
.lyr-dots span:nth-child(2){animation-delay:.2s}.lyr-dots span:nth-child(3){animation-delay:.4s}
.lyr-attr{font-size:10px;margin-top:8px}
@keyframes lyr-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes lyr-dot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}
@media (prefers-reduced-motion: reduce){.lyr-line.cur,.lyr-dots span{animation:none}}
`;

/** "♪ Intro · · ·" shown before the first synced line is reached. */
function LyricsIntro({ className = 'lyr-intro' }: { className?: string }) {
  return (
    <div className={className} aria-label="Intro: lyrics start soon">
      <span aria-hidden>♪</span> Intro
      <span className="lyr-dots" aria-hidden><span>·</span> <span>·</span> <span>·</span></span>
    </div>
  );
}

const PREVIEW_LINES = 5;

function LyricsPreview() {
  const t = useCurrentTrack();
  const { status, lyrics } = useLyrics(t);
  const synced = status === 'found' ? lyrics?.synced ?? null : null;
  // Re-render only when the sung line changes, not on every position tick.
  const idx = useDrift((s) => (synced ? currentLineIndex(synced, s.positionMs) : -1));
  if (status === 'loading' || status === 'idle') return <div className="faint" style={{ fontSize: 14 }}>Looking for lyrics…</div>;
  if (!lyrics || status !== 'found') return <div className="faint" style={{ fontSize: 14 }}>No lyrics found for this song.</div>;
  const lines = lyrics.synced;
  if (!lines) {
    const first = (lyrics.plain ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, PREVIEW_LINES);
    if (!first.length) return <div className="muted" style={{ fontSize: 15 }}>{lyrics.instrumental ? 'This one’s instrumental.' : 'No lyrics found for this song.'}</div>;
    return (
      <div>
        <div className="lyr-lines lyr-plain">{first.map((l, i) => <div key={i} className="lyr-line">{l}</div>)}</div>
        <div className="faint lyr-attr">{lyrics.attribution} · not synced</div>
      </div>
    );
  }
  // A window of real lines only (never blank placeholder rows): one previous line if there is one,
  // the current line, then upcoming lines. Before the first line: an intro indicator + the first lines.
  let rows: number[];
  if (idx < 0) {
    rows = Array.from({ length: Math.min(PREVIEW_LINES - 1, lines.length) }, (_, i) => i);
  } else {
    const end = Math.min(lines.length, Math.max(idx, 1) - 1 + PREVIEW_LINES);
    const start = Math.max(0, end - PREVIEW_LINES);
    rows = Array.from({ length: end - start }, (_, i) => start + i);
  }
  return (
    <div aria-live="off">
      <div className="lyr-lines">
        {idx < 0 && <LyricsIntro />}
        {rows.map((i) => (
          <div key={i} className={`lyr-line${i === idx ? ' cur' : i < idx ? ' past' : ''}`} aria-current={i === idx ? 'true' : undefined}>
            {lines[i].text || '♪'}
          </div>
        ))}
      </div>
      <div className="faint lyr-attr">{lyrics.attribution}</div>
    </div>
  );
}

function NowPlayingPanel({ overlay }: { overlay?: boolean }) {
  const t = useCurrentTrack();
  const queue = useDrift((s) => s.queue);
  const tracks = useDrift((s) => s.tracks);
  const setPanelOpen = useDrift((s) => s.setPanelOpen);
  const playFromQueue = useDrift((s) => s.playFromQueue);
  const fromPlName = useDrift((s) => s.playlists.find((p) => p.id === s.playingFromPlaylistId)?.name);
  return (
    <aside aria-label="Now playing" className="drift-panel" style={{ width: 'var(--panel-w)', flex: 'none', borderLeft: '1px solid var(--hairline)', padding: '28px 24px 32px', display: 'flex', flexDirection: 'column', gap: 18, overflowY: 'auto',
      ...(overlay ? { position: 'fixed', top: 0, right: 0, bottom: 77, zIndex: 45, background: 'var(--bg)', boxShadow: '-12px 0 32px rgba(0,0,0,.35)' } : {}) }}>
      <style>{'.queue-row:hover,.queue-row:focus-visible{background:var(--accent-soft)!important}'}</style>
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
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}><Link to={`/artist?name=${encodeURIComponent(t.artist)}`} style={{ color: 'inherit' }}>{t.artist}</Link> · {t.album}</div>
            <div className="row muted" style={{ gap: 6, fontSize: 11, marginTop: 8 }}>
              {fromPlName ? <>From {fromPlName} via</> : <>Playing via</>} <SourceBadge source={activeSource(t) ?? t.sources[0]} />
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <AddToPlaylist trackId={t.id} />
            <Link to={`/similar?seed=${encodeURIComponent(t.id)}`} className="pill sm">Find similar</Link>
          </div>
          <section className="lyr-block drift-panel-lyrics" aria-label="Lyrics">
            <style>{LYRICS_CSS}</style>
            <div className="lyr-head">
              <span className="eyebrow lyr-label"><Icon name="music" size={14} />Lyrics</span>
              <Link to="/now-playing?tab=lyrics" className="pill sm lyr-more">Full lyrics ›</Link>
            </div>
            <LyricsPreview />
          </section>
          <div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="eyebrow">Up next</span>
              <Link to="/now-playing?tab=queue" className="link" style={{ fontSize: 12 }}>Open queue</Link>
            </div>
            {queue.slice(0, 5).map((q, i) => {
              const qt = tracks[q.trackId];
              if (!qt) return null;
              return (
                <button key={`${q.trackId}-${i}`} type="button" className="queue-row" onClick={() => playFromQueue(i)} aria-label={`Play ${qt.title} by ${qt.artist} now`} title="Play now"
                  style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 6px', margin: '0 -6px', border: 'none', borderBottom: '1px solid var(--hairline)', borderRadius: 8, background: 'transparent', cursor: 'pointer', textAlign: 'left', boxSizing: 'content-box' }}>
                  <TrackCover track={qt} size={32} />
                  <span style={{ minWidth: 0, display: 'block' }}>
                    <span className="truncate" style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>{qt.title}</span>
                    <span className="truncate muted" style={{ display: 'block', fontSize: 11 }}>{qt.artist} · {q.reason}</span>
                  </span>
                </button>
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

/** The ticking part of the player (time labels + seek slider), isolated so only it re-renders on position updates. */
function PositionRow({ dur, disabled }: { dur: number; disabled: boolean }) {
  const positionMs = useDrift((s) => s.positionMs);
  return (
    <div style={{ width: '100%', maxWidth: 560, display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', contain: 'layout style' }}>
      <span style={{ color: 'var(--text)' }}>{formatMs(positionMs)}</span>
      <Slider min={0} max={Math.max(1, dur)} value={Math.min(positionMs, dur)} onChange={seekTo} aria-label="Song position" disabled={disabled} style={{ flex: 1 }} />
      <span>-{formatMs(Math.max(0, dur - positionMs))}</span>
    </div>
  );
}

function PlayerBar() {
  const spotifyErr = useSpotifyError();
  const t = useCurrentTrack();
  // Narrow subscription: everything the bar shows except the position (see PositionRow).
  const s = useDrift(useShallow((st) => ({
    panelOpen: st.panelOpen, setPanelOpen: st.setPanelOpen, shuffle: st.shuffle, toggleShuffle: st.toggleShuffle, prev: st.prev,
    togglePlay: st.togglePlay, isPlaying: st.isPlaying, repeat: st.repeat, cycleRepeat: st.cycleRepeat, volume: st.volume, setVolume: st.setVolume,
  })));
  const collapsed = useNavCollapsed();
  const mode = playbackModeFor(t);
  const dur = t?.durationMs ?? 0;
  return (
    <footer aria-label="Player" className="drift-player" style={{ display: 'flex', borderTop: '1px solid var(--hairline)', minHeight: 76 }}>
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
          <PositionRow dur={dur} disabled={!t} />
          {t && mode === 'preview' && <div className="faint" style={{ fontSize: 10 }}>Preview mode: {activeSource(t) === 'youtube' ? 'YouTube' : 'Spotify'} playback turns on once connected</div>}
          {t && mode === 'spotify' && spotifyErr && <div style={{ fontSize: 10, color: 'var(--danger)' }}>{spotifyErr}</div>}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className={`icon-btn ${s.panelOpen ? 'on' : ''}`} onClick={() => s.setPanelOpen(!s.panelOpen)} aria-label="Now Playing panel" aria-pressed={s.panelOpen} title="Now Playing panel"><Icon name="panel" /></button>
          <Icon name="volume" className="muted" />
          <Slider min={0} max={1} step={0.01} value={s.volume} onChange={s.setVolume} aria-label="Volume" style={{ width: 100 }} />
        </div>
      </div>
    </footer>
  );
}

const ACCENT_HEX: Record<string, string> = { blue: '#8CB8FF', lavender: '#B9A6FF', coral: '#FF8A73', amber: '#FFC163', rose: '#FF8FB8', ice: '#A8E6FF', silver: '#C9CCD3', white: '#2F66D0' };

export function useThemeSync() {
  const accent = useDrift((s) => s.settings.accent);
  // The wind designs are dark-only; only Classic honours the light ('white') accent theme.
  const classic = useDesign((d) => d.id) === 'classic';
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = classic && accent === 'white' ? 'light' : 'dark';
    el.dataset.accent = accent;
  }, [accent, classic]);
  // Browser tab icon: the logo on a dark rounded tile, in the accent colour.
  useEffect(() => {
    const color = ACCENT_HEX[accent] ?? '#8CB8FF';
    const tile = accent === 'white' ? '#FFFFFF' : '#0E0F13';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${tile}"/><g transform="translate(14 14) scale(0.72)">${logoMarkup(color)}</g></svg>`;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    link.type = 'image/svg+xml';
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }, [accent]);
}

export function AppShell() {
  const panelOpen = useDrift((s) => s.panelOpen);
  const overlayPanel = useOverlayPanel();
  // On a narrow window the panel would cover the page, so start with it closed there (open it from the player bar).
  useEffect(() => { if (overlayPanel) useDrift.getState().setPanelOpen(false); }, [overlayPanel]);
  // Escape closes the sliding panel.
  useEffect(() => {
    if (!overlayPanel || !panelOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') useDrift.getState().setPanelOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayPanel, panelOpen]);
  const loc = useLocation();
  const navigate = useNavigate();
  const onboarded = useDrift((s) => s.settings.hasOnboarded);
  const [hydrated, setHydrated] = useState(() => useDrift.persist.hasHydrated());
  useEffect(() => {
    if (useDrift.persist.hasHydrated()) { setHydrated(true); return; }
    return useDrift.persist.onFinishHydration(() => setHydrated(true));
  }, []);
  useEffect(() => {
    // Wait until saved data has loaded from IndexedDB, or returning users get bounced to the welcome screen.
    if (!hydrated) return;
    if (!onboarded && loc.pathname === '/') navigate('/welcome', { replace: true });
  }, [hydrated, onboarded, loc.pathname, navigate]);
  // Keyboard shortcuts: space = play/pause, shift+arrows = prev/next (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      const s = useDrift.getState();
      if (spaceTogglesPlayback(e)) { e.preventDefault(); s.togglePlay(); }
      if (e.shiftKey && e.key === 'ArrowRight') skipNext();
      if (e.shiftKey && e.key === 'ArrowLeft') s.prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="drift-shell" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <Sidebar />
        <main className="drift-main" style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
          <NavArrows />
          <PageTransition />
        </main>
        {panelOpen && !overlayPanel && <NowPlayingPanel />}
        {panelOpen && overlayPanel && (
          <>
            <div aria-hidden onClick={() => useDrift.getState().setPanelOpen(false)} style={{ position: 'fixed', inset: '0 0 77px 0', zIndex: 44, background: 'rgba(0,0,0,.25)' }} />
            <NowPlayingPanel overlay />
          </>
        )}
      </div>
      <PlayerBar />
      <Tour />
    </div>
  );
}
