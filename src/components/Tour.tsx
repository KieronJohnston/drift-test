// Guided tour over the real app: a dim overlay with a spotlight cut-out around each target and a
// callout card. Mounted once in AppShell. Start it with requestTour() (runs as soon as Home is
// showing, after the page transition) or startTour() (right away). Esc skips, arrows navigate.
// Persistence: localStorage 'drift.tourSeen' once the tour is finished/skipped (or declined in the
// welcome flow), 'drift.tourPending' while a requested tour waits for Home.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { create } from 'zustand';
import { useDrift } from '../store/useDrift';
import { useActiveDesign } from '../designs/DesignHost';
import './onboarding.css';

/* ---------- onboarding flags (localStorage) ---------- */
export const ONBOARD_DESIGN_KEY = 'drift.onboardDesignSeen';
export const TOUR_SEEN_KEY = 'drift.tourSeen';
const PENDING_KEY = 'drift.tourPending';
export const hasSeen = (key: string): boolean => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
export const markSeen = (key: string): void => { try { localStorage.setItem(key, '1'); } catch { /* storage unavailable */ } };
const setPendingLS = (on: boolean) => { try { if (on) localStorage.setItem(PENDING_KEY, '1'); else localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ } };

/* ---------- store ---------- */
type TourState = { active: boolean; step: number; pending: boolean };
export const useTour = create<TourState>(() => ({ active: false, step: 0, pending: hasSeen(PENDING_KEY) }));
/** Start the tour now (call while the app frame is showing). */
export const startTour = () => { setPendingLS(false); useTour.setState({ active: true, step: 0, pending: false }); };
/** Start the tour the next time Home is on screen (after its page transition). */
export const requestTour = () => { setPendingLS(true); useTour.setState({ pending: true }); };
export const endTour = () => { markSeen(TOUR_SEEN_KEY); setPendingLS(false); useTour.setState({ active: false, step: 0, pending: false }); };

/* ---------- steps ---------- */
type Side = 'right' | 'left' | 'below' | 'above';
interface TourStep { title: string; body: string; targets: string[]; prefer: Side[]; openPanel?: boolean }
const STEPS: TourStep[] = [
  { title: 'Your menu', body: 'Every page lives here: Home, Search, your Library, Stats, Similar Songs and Import & Connect. Collapse it for more room.',
    targets: ['.drift-sidebar'], prefer: ['right'] },
  { title: 'Back and forward', body: 'These arrows work like a browser’s, so after opening an artist or album you can always step back to where you were.',
    targets: ['.drift-navbar'], prefer: ['below', 'right'] },
  { title: 'Smart Flow moods', body: 'Tap a mood to start a flow. Drift keeps the music going with songs that follow whatever’s playing.',
    targets: ['section[aria-label="Start a Smart Flow"]', 'section[aria-label="What is Smart Flow"]', 'section[aria-label*="Smart Flow" i]'], prefer: ['below', 'above', 'right', 'left'] },
  { title: 'Search', body: 'Find songs, artists and albums across Spotify, YouTube and your own music files.',
    targets: ['.drift-nav-link[href="/search"]'], prefer: ['right', 'below'] },
  { title: 'The player', body: 'Play, skip, shuffle and repeat from here. The panel button on the right shows or hides the Now Playing panel.',
    targets: ['.drift-player'], prefer: ['above'] },
  { title: 'Now Playing and lyrics', body: 'Lyrics follow the song here while it plays. Open Full lyrics for the whole text, or the expand button for full screen.',
    targets: ['.drift-panel-lyrics', '.drift-panel'], prefer: ['left', 'below', 'above'], openPanel: true },
  { title: 'Your stats', body: 'Top songs, artists and listening habits, from what you play in Drift plus any Spotify history you import.',
    targets: ['.drift-nav-link[href="/stats"]'], prefer: ['right', 'below'] },
  { title: 'Settings', body: 'Change the design, wind quality and page transition speed here, and replay this tour whenever you like.',
    targets: ['.drift-sidebar a[href="/settings"]', 'a[href="/settings"]'], prefer: ['right', 'above'] },
];

function findTarget(step: TourStep): HTMLElement | null {
  for (const sel of step.targets) {
    let els: NodeListOf<HTMLElement>;
    try { els = document.querySelectorAll<HTMLElement>(sel); } catch { continue; }
    // Skip copies in a page layer that is animating out (pick the last visible match).
    for (let i = els.length - 1; i >= 0; i--) {
      const r = els[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return els[i];
    }
  }
  return null;
}

type Rect = { top: number; left: number; width: number; height: number };
const PAD = 6;
const GAP = 14;
const EDGE = 12;
const sameRect = (a: Rect | null, b: Rect | null) => !!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;

/** Spotlight rect: the target plus padding, kept inside the viewport. */
function spotFor(r: DOMRect): Rect {
  const vw = window.innerWidth; const vh = window.innerHeight;
  const top = Math.max(4, Math.round(r.top - PAD));
  const left = Math.max(4, Math.round(r.left - PAD));
  const bottom = Math.min(vh - 4, Math.round(r.bottom + PAD));
  const right = Math.min(vw - 4, Math.round(r.right + PAD));
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function placeCard(spot: Rect | null, prefer: Side[], w: number, h: number): { top: number; left: number } {
  const vw = window.innerWidth; const vh = window.innerHeight;
  const centre = { top: Math.max(EDGE, (vh - h) / 2), left: Math.max(EDGE, (vw - w) / 2) };
  if (!spot) return centre;
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), vw - w - EDGE);
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), vh - h - EDGE);
  const right = spot.left + spot.width; const bottom = spot.top + spot.height;
  const fits: Record<Side, () => { top: number; left: number } | null> = {
    right: () => (right + GAP + w <= vw - EDGE ? { left: right + GAP, top: clampY(spot.top + Math.min(spot.height, 220) / 2 - h / 2) } : null),
    left: () => (spot.left - GAP - w >= EDGE ? { left: spot.left - GAP - w, top: clampY(spot.top + Math.min(spot.height, 260) / 2 - h / 2 + 40) } : null),
    below: () => (bottom + GAP + h <= vh - EDGE ? { top: bottom + GAP, left: clampX(spot.left + Math.min(spot.width, 420) / 2 - w / 2) } : null),
    above: () => (spot.top - GAP - h >= EDGE ? { top: spot.top - GAP - h, left: clampX(spot.left + spot.width / 2 - w / 2) } : null),
  };
  const order = [...prefer, ...(['right', 'below', 'above', 'left'] as Side[]).filter((s) => !prefer.includes(s))];
  for (const s of order) { const p = fits[s](); if (p) return p; }
  return centre;
}

export function Tour() {
  const { active, step, pending } = useTour();
  const loc = useLocation();
  const transitionMs = useActiveDesign().transitionMs;

  // A requested tour starts once Home is showing and its page transition has played.
  useEffect(() => {
    if (!pending || active || loc.pathname !== '/') return;
    const t = window.setTimeout(startTour, transitionMs + 350);
    return () => window.clearTimeout(t);
  }, [pending, active, loc.pathname, transitionMs]);

  if (!active) return null;
  return <TourOverlay step={Math.min(step, STEPS.length - 1)} />;
}

function TourOverlay({ step }: { step: number }) {
  const cur = STEPS[step];
  const [spot, setSpot] = useState<Rect | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [size, setSize] = useState({ w: 340, h: 200 });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length - 1;

  const go = (i: number) => { if (i < 0) return; if (i >= STEPS.length) endTour(); else useTour.setState({ step: i }); };

  // Open the Now Playing panel for its step (and close it again afterwards if the tour opened it).
  useEffect(() => {
    if (!cur.openPanel || useDrift.getState().panelOpen) return;
    useDrift.getState().setPanelOpen(true);
    return () => useDrift.getState().setPanelOpen(false);
  }, [cur]);

  // Follow the target every frame (handles resize, scroll, sidebar collapse and page transitions);
  // state only updates when the rect actually changes. Falls back to a centred card if not found.
  useEffect(() => {
    setSpot(null); setGaveUp(false);
    let raf = 0; let frame = 0; let el: HTMLElement | null = null; let scrolled = false; let prev: Rect | null = null;
    const giveUp = window.setTimeout(() => setGaveUp(true), 900);
    const tick = () => {
      frame++;
      if (!el || !el.isConnected || frame % 15 === 0) el = findTarget(cur);
      const r = el?.getBoundingClientRect();
      let next: Rect | null = null;
      if (el && r && r.width > 0 && r.height > 0) {
        if (!scrolled) {
          scrolled = true;
          const vh = window.innerHeight;
          if ((r.top < 0 || r.bottom > vh - 40) && r.height < vh * 0.7) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        next = spotFor(r);
      }
      if (!(next === prev || sameRect(next, prev))) { prev = next; setSpot(next); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(giveUp); };
  }, [cur]);

  // Measure the card so it can be placed beside the spotlight.
  useLayoutEffect(() => {
    const c = cardRef.current;
    if (!c) return;
    const w = c.offsetWidth; const h = c.offsetHeight;
    if (w !== size.w || h !== size.h) setSize({ w, h });
  });

  useEffect(() => { nextRef.current?.focus({ preventScroll: true }); }, [step]);

  // Keyboard: Esc skips, arrows move, Tab stays inside the card.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endTour(); return; }
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey && e.key !== 'Tab') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); go(useTour.getState().step + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); go(useTour.getState().step - 1); }
      else if (e.key === 'Tab') {
        const items = Array.from(cardRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []);
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const n = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
        items[n].focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const showCard = !!spot || gaveUp;
  const pos = placeCard(spot, cur.prefer, size.w, size.h);
  const body = !spot && gaveUp && cur.openPanel
    ? 'Open the Now Playing panel from the player bar to see lyrics while a song plays, with Full lyrics and a full-screen button.'
    : cur.body;

  return (
    <div className="tour-root">
      {/* Catches clicks so the app can't be used (or navigated) mid-tour; dims fully when there is no spotlight. */}
      <div className={`tour-blocker${spot ? '' : ' dim'}`} aria-hidden />
      {spot && <div className="tour-spot" aria-hidden style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />}
      {showCard && (
        <div ref={cardRef} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body"
          style={{ top: pos.top, left: pos.left }}>
          <div className="tour-top">
            <span className="tour-count" aria-label={`Step ${step + 1} of ${STEPS.length}`}>{step + 1} / {STEPS.length}</span>
            <button type="button" className="tour-skip" onClick={endTour}>Skip tour</button>
          </div>
          <h2 id="tour-title">{cur.title}</h2>
          <p id="tour-body">{body}</p>
          <div className="tour-actions">
            <span className="tour-dots" aria-hidden>{STEPS.map((_, i) => <span key={i} className={i === step ? 'on' : ''} />)}</span>
            <button type="button" className="pill sm" onClick={() => go(step - 1)} disabled={step === 0} style={step === 0 ? { opacity: 0.45 } : undefined}>Back</button>
            <button ref={nextRef} type="button" className="pill sm primary" onClick={() => go(step + 1)}>{last ? 'Done' : 'Next'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
