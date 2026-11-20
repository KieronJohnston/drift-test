// Top-level transition between the app frame (AppShell) and the full-screen routes.
//
// PageTransition only sees routes inside the shell's <main>; /now-playing renders outside the
// shell, so switching between the two would otherwise be an instant swap. This wraps <Routes>
// with the same keep-the-old-element technique: when the route "group" changes ('shell' for
// every AppShell route, 'full' for /now-playing), the previous group's tree is kept mounted for
// the transition length in a fixed, inert layer whose location is frozen (UNSAFE_LocationContext),
// while the new group mounts underneath. Layers are keyed so the leaving group keeps its React
// instance (no remount); a group that comes back mid-transition is mounted fresh, because the
// exit effects mutate the leaving layer's DOM (letter splits, shard clones).
//
// - Gale: wind. shell → full: the shell page's own exit effect (effectFor(fromRoute)) on its page
//   layer plus the sidebar / player bar / panel blown off the edges; enter = the nowplaying effect.
//   full → shell: nowplaying exit; enter = the destination page's effect on its page layer plus the
//   shell chrome blown in from the edges. Exit [0, 0.62T], enter [0.3T, T], T = Settings speed.
// - Cirrus / Vortex: 180ms fade. Classic: instant. prefers-reduced-motion: 120ms crossfade.
// - REPLACE navigations, changes within a group, and welcome / callback swap instantly.
// - Keyboard: both groups bind window keydown listeners (AppShell: Space, Shift+arrows, Escape for
//   the overlay panel; NowPlaying: Space, Escape = leave). While both trees are mounted a capture
//   listener handles Space once and stops the leaving tree's Escape (see useKeyGuard).
import { Suspense, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Routes, useLocation, useNavigate, UNSAFE_LocationContext as LocationContext } from 'react-router-dom';
import { useActiveDesign } from './DesignHost';
import { classifyNav, RAPID_MS } from './rapidNav';
import { effectFor } from './wind/effects';
import { seeded, EASE_OUT, EASE_BACK } from './wind/helpers';
import type { WindCtx } from './wind/types';
import { spaceTogglesPlayback } from '../lib/keys';
import { useDrift } from '../store/useDrift';
import './screen-transition.css';

type Mode = 'wind' | 'fade' | 'cross';
type Group = 'shell' | 'full' | 'welcome' | 'callback';
type LocCtx = React.ContextType<typeof LocationContext>;
interface Exit { id: number; key: string; group: Group; from: string; to: string; loc: LocCtx; mode: Mode; ms: number }

const FADE_MS = 180;
const CROSS_MS = 120;
let seq = 0;

export function groupOf(path: string): Group {
  const p = path.replace(/\/+$/, '') || '/';
  if (p === '/now-playing') return 'full';
  if (p === '/welcome') return 'welcome';
  if (p === '/callback') return 'callback';
  return 'shell';
}
const animatable = (g: Group) => g === 'shell' || g === 'full';

const prefersReduced = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function pickMode(theme: string, transitionMs: number): { mode: Mode; ms: number } | null {
  if (theme === 'classic') return null;
  if (prefersReduced()) return { mode: 'cross', ms: CROSS_MS };
  if (theme === 'gale' && transitionMs > 0) return { mode: 'wind', ms: transitionMs };
  return { mode: 'fade', ms: FADE_MS };
}

// ---------- chrome (sidebar / player bar / panel) ----------
const baseOf = (el: Element) => { const t = getComputedStyle(el).transform; return t && t !== 'none' ? ` ${t}` : ''; };
const T = (b: string, x = 0, y = 0, r = 0, s = 1, k = 0) =>
  `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(1)}deg) skewX(${k.toFixed(1)}deg) scale(${s.toFixed(3)})${b}`;

interface Part { el: HTMLElement; r: DOMRect; b: string }
interface Chrome { side: 'left' | 'right' | 'down'; box: Part; kids: Part[] }

function readChrome(root: HTMLElement): Chrome[] {
  const part = (el: HTMLElement): Part => ({ el, r: el.getBoundingClientRect(), b: baseOf(el) });
  const out: Chrome[] = [];
  const add = (side: Chrome['side'], sel: string, kidSel: string, max: number) => {
    const box = root.querySelector<HTMLElement>(sel);
    if (!box || !box.getClientRects().length) return;
    const kids = Array.from(box.querySelectorAll<HTMLElement>(kidSel)).filter((k) => k.getClientRects().length).slice(0, max);
    out.push({ side, box: part(box), kids: kids.map(part) });
  };
  add('left', '.drift-sidebar', ':scope > *', 12);
  add('down', '.drift-player', '.icon-btn, :scope > div:first-child > *', 10);
  add('right', '.drift-panel', ':scope > :not(style)', 8);
  return out;
}

/** Sidebar blown off to the left, panel to the right, player bar dropped off the bottom; pieces first, then the frames. */
function chromeOut(parts: Chrome[], delay: number, ms: number, rand: () => number, list: Animation[]) {
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const { side, box, kids } of parts) {
    kids.forEach(({ el, r, b }, i) => {
      const start = Math.min(0.4, 0.04 + i * 0.035 + rand() * 0.04);
      const lift = -(40 + rand() * 160);
      const spin = 25 + rand() * 60;
      const to = side === 'left' ? T(b, -(r.right + 80 + rand() * 200), lift, -spin, 0.8, -20)
        : side === 'right' ? T(b, vw - r.left + 80 + rand() * 200, lift, spin, 0.8, 20)
        : T(b, (rand() - 0.5) * 220, vh - r.top + 40 + rand() * 80, (rand() - 0.5) * 2 * spin, 0.7);
      const lean = side === 'left' ? T(b, 10, -3, 3) : side === 'right' ? T(b, -10, -3, -3) : T(b, 0, -10, 0, 1.06);
      list.push(el.animate([{ transform: T(b), opacity: 1 }, { transform: lean, opacity: 1, offset: 0.22 }, { transform: to, opacity: 0 }],
        { delay: delay + start * ms, duration: (1 - start) * ms, easing: 'cubic-bezier(.45,0,.8,.5)', fill: 'both' }));
    });
    const { el, r, b } = box;
    const to = side === 'left' ? T(b, -(r.width + 60), 0, 0, 1, -14) : side === 'right' ? T(b, r.width + 60, 0, 0, 1, 14) : T(b, 0, r.height + 30, 0, 1, -10);
    list.push(el.animate([{ transform: T(b), opacity: 1 }, { transform: to, opacity: 0.2 }],
      { delay: delay + 0.32 * ms, duration: 0.66 * ms, easing: 'cubic-bezier(.5,0,.85,.4)', fill: 'both' }));
  }
}

/** The frames gust in from their edges, then their pieces land one after another with an overshoot. */
function chromeIn(parts: Chrome[], delay: number, ms: number, rand: () => number, list: Animation[]) {
  for (const { side, box, kids } of parts) {
    const { el, r, b } = box;
    const from = side === 'left' ? T(b, -(r.width + 40), 0, 0, 1, -16) : side === 'right' ? T(b, r.width + 40, 0, 0, 1, 16) : T(b, 0, r.height + 20, 0, 1, -10);
    list.push(el.animate([{ transform: from, opacity: 0 }, { transform: T(b), opacity: 1 }],
      { delay, duration: 0.55 * ms, easing: EASE_OUT, fill: 'backwards' }));
    kids.forEach(({ el: k, b: kb }, i) => {
      const start = Math.min(0.5, 0.16 + i * 0.035 + rand() * 0.03);
      const kFrom = side === 'left' ? T(kb, -(120 + rand() * 120), -(10 + rand() * 40), -(10 + rand() * 25), 0.85, -22)
        : side === 'right' ? T(kb, 120 + rand() * 120, -(10 + rand() * 40), 10 + rand() * 25, 0.85, 22)
        : T(kb, (rand() - 0.5) * 60, 60 + rand() * 30, (rand() - 0.5) * 60, 0.6);
      list.push(k.animate([{ transform: kFrom, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: T(kb), opacity: 1 }],
        { delay: delay + start * ms, duration: Math.min(0.5, 1 - start) * ms, easing: EASE_BACK, fill: 'backwards' }));
    });
  }
}

const pageLayerOf = (root: HTMLElement): { page: HTMLElement; main: HTMLElement | null } => {
  const main = root.querySelector<HTMLElement>('main.drift-main, .drift-main');
  const page = main?.querySelector<HTMLElement>('.pt-stage > .pt-layer.pt-cur') ?? main ?? root;
  return { page, main };
};
const isLoading = (el: HTMLElement) => !!el.querySelector('[aria-busy="true"]');

/** While both trees are mounted, keep Space from toggling twice and the leaving tree's Escape from firing. */
function useKeyGuard(exiting: Exit | null) {
  const navigate = useNavigate();
  const group = exiting?.group;
  const id = exiting?.id ?? 0;
  useLayoutEffect(() => {
    if (!group) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Stop everyone (the leaving NowPlaying would navigate back again; the leaving shell would close its panel).
        e.stopImmediatePropagation();
        // Entering full screen: Escape should still leave it, like the live page would.
        if (group === 'shell') { if (window.history.length > 1) navigate(-1); else navigate('/'); }
        return;
      }
      if (spaceTogglesPlayback(e)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!e.repeat) useDrift.getState().togglePlay();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

const screenFallback = <div className="page muted" aria-busy="true">Loading…</div>;

export function ScreenTransition({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const locCtx = useContext(LocationContext);
  const design = useActiveDesign();
  const path = loc.pathname;
  const group = groupOf(path);

  const oldRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef(0);
  const committed = useRef<{ group: Group; path: string; loc: LocCtx }>({ group, path, loc: locCtx });

  const [shown, setShown] = useState<{ group: Group; key: string }>({ group, key: `g:${group}:0` });
  const [exiting, setExiting] = useState<Exit | null>(null);

  if (group !== shown.group) {
    // Adjust during render so the leaving tree's instance carries over into the exiting layer.
    const snap = committed.current;
    const rapid = classifyNav(loc.key, design.transitionMs);
    const base = locCtx.navigationType === 'REPLACE' || !animatable(group) || !animatable(shown.group)
      ? null : pickMode(design.theme, design.transitionMs);
    // Spam-clicking: skip the wind effects and just switch with a very short fade.
    const pick = base && rapid ? { mode: 'cross' as Mode, ms: RAPID_MS } : base;
    const id = ++seq;
    setShown({ group, key: `g:${group}:${id}` });
    setExiting(pick && snap.group === shown.group
      ? { id, key: shown.key, group: shown.group, from: snap.path, to: path, loc: snap.loc, mode: pick.mode, ms: pick.ms }
      : null);
  }

  useLayoutEffect(() => {
    committed.current = { group, path, loc: locCtx };
  });

  // Window scroll (the full-screen page scrolls the document; the shell scrolls inside <main>).
  useLayoutEffect(() => {
    const on = () => { scrollRef.current = window.scrollY; };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  useKeyGuard(exiting);

  const exitId = exiting?.id ?? 0;
  useLayoutEffect(() => {
    if (!exiting) return;
    const oldEl = oldRef.current;
    const newEl = newRef.current;
    const { ms, mode, id } = exiting;
    // Pin the leaving page where the user saw it, then start the new one at the top.
    newEl?.style.removeProperty('top');
    newEl?.style.removeProperty('height');
    if (oldEl) {
      const s = scrollRef.current;
      oldEl.style.top = `${-s}px`;
      oldEl.style.height = `${s + window.innerHeight}px`;
    }
    if (window.scrollY !== 0) window.scrollTo(0, 0);
    scrollRef.current = 0;
    if (oldEl && newEl && oldEl.contains(document.activeElement)) {
      newEl.tabIndex = -1;
      newEl.focus({ preventScroll: true });
      newEl.addEventListener('blur', () => newEl.removeAttribute('tabindex'), { once: true });
    }

    const anims: Animation[] = [];
    const run = (el: Element | null, k: Keyframe[], o: KeyframeAnimationOptions) => {
      if (el && typeof el.animate === 'function') anims.push(el.animate(k, o));
    };
    if (mode === 'wind' && oldEl && newEl) {
      const rand = seeded(id * 7919 + 29);
      const exitMs = Math.round(ms * 0.62);
      const enterAt = Math.round(ms * 0.3);
      const enterMs = ms - enterAt;
      const screen = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
      const base = { fromRoute: exiting.from, toRoute: exiting.to, total: ms, rand };

      // ---- exit ----
      try {
        if (exiting.group === 'shell') {
          const { page, main } = pageLayerOf(oldEl);
          if (getComputedStyle(page).position === 'static') page.style.position = 'relative'; // leaving layer: thrown away
          const chrome = readChrome(oldEl);
          anims.push(...effectFor(exiting.from).exit({ ...base, layer: page, view: (main ?? page).getBoundingClientRect(), delay: 0, ms: exitMs } as WindCtx));
          chromeOut(chrome, 0, exitMs, rand, anims);
        } else {
          anims.push(...effectFor(exiting.from).exit({ ...base, layer: oldEl, view: screen, delay: 0, ms: exitMs } as WindCtx));
        }
      } catch (e) { console.error('Wind exit failed', e); }
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: Math.round(exitMs * 0.3), delay: Math.round(exitMs * 0.7), easing: 'ease-in', fill: 'forwards' });

      // ---- enter ----
      try {
        if (groupOf(exiting.to) === 'shell') {
          const { page, main } = pageLayerOf(newEl);
          const chrome = readChrome(newEl);
          chromeIn(chrome, enterAt, enterMs, rand, anims);
          if (!isLoading(page)) anims.push(...effectFor(exiting.to).enter({ ...base, layer: page, view: (main ?? page).getBoundingClientRect(), delay: enterAt, ms: enterMs } as WindCtx));
          else run(page, [{ opacity: 0 }, { opacity: 1 }], { duration: enterMs, delay: enterAt, easing: 'ease-out', fill: 'backwards' });
        } else if (!isLoading(newEl)) {
          anims.push(...effectFor(exiting.to).enter({ ...base, layer: newEl, view: screen, delay: enterAt, ms: enterMs } as WindCtx));
        } else {
          run(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: enterMs, delay: enterAt, easing: 'ease-out', fill: 'backwards' });
        }
      } catch (e) { console.error('Wind enter failed', e); }
    } else if (mode === 'fade') {
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: ms * 0.6, easing: 'ease-in', fill: 'forwards' });
      run(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
    } else {
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'linear', fill: 'forwards' });
      run(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'linear', fill: 'backwards' });
    }
    const t = window.setTimeout(() => setExiting((e) => (e?.id === id ? null : e)), ms);
    return () => { window.clearTimeout(t); anims.forEach((a) => a.cancel()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitId]);

  const layer = (key: string, value: LocCtx, old: boolean) => (
    <div
      key={key}
      ref={old ? oldRef : newRef}
      className={old ? 'st-layer st-old' : 'st-layer st-cur'}
      inert={old || undefined}
      aria-hidden={old || undefined}
    >
      <LocationContext.Provider value={value}>
        <Suspense fallback={old ? null : screenFallback}>
          <Routes>{children}</Routes>
        </Suspense>
      </LocationContext.Provider>
    </div>
  );

  return (
    <div className={exiting ? `st-stage st-animating st-${exiting.mode}` : 'st-stage'}>
      {exiting && layer(exiting.key, exiting.loc, true)}
      {layer(shown.key, locCtx, false)}
    </div>
  );
}
