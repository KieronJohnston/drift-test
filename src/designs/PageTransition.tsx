// Wraps the routed page inside the app frame and owns the page-change animation.
//
// How it works: every committed route element (useOutlet) is remembered. When the pathname
// changes, the previous element is kept mounted for the length of the transition in an
// absolutely positioned, inert layer (with its old location frozen so it never re-reads the
// new URL), while the new page mounts behind it. Layers are keyed by pathname, so the page that
// becomes "exiting" keeps its React instance (no remount, no refetch). Animations run with the
// Web Animations API on transform/opacity only; the exiting layer is dropped right after.
//
// - Gale: per-page wind effects (src/designs/wind/effects/*): the leaving page's pieces are blown away
//   (exit, by OLD route) and the new page's pieces blown in (enter, by NEW route). Length = Settings speed.
// - Cirrus / Vortex: a 180ms fade + slight rise. Classic: instant swap.
// - prefers-reduced-motion: 120ms crossfade (instant on Classic).
// - Rapid clicks: a new change drops the current exiting layer at once and restarts from the
//   page that was entering. Same-path navigations (incl. ?query changes) never animate,
//   nor do redirects (REPLACE navigations).
import { Suspense, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useLocation, useOutlet, UNSAFE_LocationContext as LocationContext } from 'react-router-dom';
import { useActiveDesign } from './DesignHost';
import { effectFor } from './wind/effects';
import { seeded } from './wind/helpers';
import { classifyNav, RAPID_MS } from './rapidNav';
import type { WindCtx } from './wind/types';
import './page-transition.css';

type Mode = 'wind' | 'fade' | 'cross';
type LocCtx = React.ContextType<typeof LocationContext>;
interface Exit { id: number; key: string; layerKey: string; to: string; el: ReactElement | null; loc: LocCtx; mode: Mode; ms: number }

const FADE_MS = 180;
const CROSS_MS = 120;
let exitSeq = 0;

const prefersReduced = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function pickMode(theme: string, transitionMs: number): { mode: Mode; ms: number } | null {
  if (theme === 'classic') return null;
  if (prefersReduced()) return { mode: 'cross', ms: CROSS_MS };
  if (theme === 'gale' && transitionMs > 0) return { mode: 'wind', ms: transitionMs };
  return { mode: 'fade', ms: FADE_MS };
}

const pageFallback = <div className="page" aria-busy="true" />;

export function PageTransition() {
  const outlet = useOutlet();
  const loc = useLocation();
  const locCtx = useContext(LocationContext);
  const design = useActiveDesign();
  const path = loc.pathname;

  const stageRef = useRef<HTMLDivElement>(null);
  const oldRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef(0);
  // The last committed page; becomes the exiting layer when the path changes.
  const committed = useRef<{ key: string; layerKey: string; el: ReactElement | null; loc: LocCtx }>({ key: path, layerKey: `p:${path}`, el: outlet, loc: locCtx });
  // Wind exits mutate the leaving copy (split letters, shards). If the user comes back to that page
  // mid-transition, it must mount fresh rather than reuse the torn-apart instance: each path gets a
  // generation that bumps whenever it starts exiting, and the generation is part of the layer key.
  const gens = useRef<Record<string, number>>({});
  const layerKeyFor = (p: string) => `p:${p}#${gens.current[p] ?? 0}`;

  const [shownPath, setShownPath] = useState(path);
  const [exiting, setExiting] = useState<Exit | null>(null);

  if (path !== shownPath) {
    // Adjust state during render (before commit) so the old page's instance is carried over
    // into the exiting layer instead of being unmounted for a frame.
    const snap = committed.current;
    const rapid = classifyNav(loc.key, design.transitionMs);
    const base = locCtx.navigationType === 'REPLACE' ? null : pickMode(design.theme, design.transitionMs);
    // Spam-clicking: skip the wind effects and just switch with a very short fade.
    const pick = base && rapid ? { mode: 'cross' as Mode, ms: RAPID_MS } : base;
    setShownPath(path);
    const willExit = !!pick && snap.key === shownPath && snap.key !== path;
    // The leaving copy keeps its current key; any later visit to that path mounts a fresh instance.
    if (willExit) gens.current[snap.key] = (gens.current[snap.key] ?? 0) + 1;
    setExiting(willExit && pick
      ? { id: ++exitSeq, key: snap.key, layerKey: snap.layerKey, to: path, el: snap.el, loc: snap.loc, mode: pick.mode, ms: pick.ms }
      : null);
  }

  useLayoutEffect(() => {
    committed.current = { key: path, layerKey: layerKeyFor(path), el: outlet, loc: locCtx };
  });

  // Track main's scroll position so the exiting page can be pinned where the user saw it.
  useLayoutEffect(() => {
    const main = stageRef.current?.closest<HTMLElement>('.drift-main');
    if (!main) return;
    const on = () => { scrollRef.current = main.scrollTop; };
    on();
    main.addEventListener('scroll', on, { passive: true });
    return () => main.removeEventListener('scroll', on);
  }, []);

  // Scroll to top on every path change (the old page, if any, is pinned in place first).
  const exitId = exiting?.id ?? 0;
  useLayoutEffect(() => {
    const main = stageRef.current?.closest<HTMLElement>('.drift-main');
    const oldEl = oldRef.current;
    // The entering layer may be a node that was an exiting layer a moment ago (quick back-and-forth).
    newRef.current?.style.removeProperty('top');
    newRef.current?.style.removeProperty('height');
    if (main && oldEl && exiting) {
      const s = scrollRef.current;
      oldEl.style.top = `${-s}px`;
      oldEl.style.height = `${s + main.clientHeight}px`;
    }
    if (main && main.scrollTop !== 0) main.scrollTop = 0;
    scrollRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownPath, exitId]);

  // Run the animation for the current exiting layer; drop it when done (or when superseded).
  useLayoutEffect(() => {
    if (!exiting) return;
    const oldEl = oldRef.current;
    const newEl = newRef.current;
    const { ms, mode, id } = exiting;
    // Don't leave focus inside the inert exiting page.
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
      // Exit phase 0 → 0.62T (old page's pieces blown away), enter phase 0.3T → T (new page's pieces blown in).
      const main = stageRef.current?.closest<HTMLElement>('.drift-main');
      const view = (main ?? newEl).getBoundingClientRect();
      const rand = seeded(id * 7919 + 13);
      const base = { view, fromRoute: exiting.key, toRoute: exiting.to, total: ms, rand };
      const exitMs = Math.round(ms * 0.62);
      const enterAt = Math.round(ms * 0.3);
      try {
        anims.push(...effectFor(exiting.key).exit({ ...base, layer: oldEl, delay: 0, ms: exitMs } as WindCtx));
      } catch (e) { console.error('Wind exit failed', e); }
      // Whatever the effect didn't fling fades out at the end of the exit phase.
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: Math.round(exitMs * 0.3), delay: Math.round(exitMs * 0.7), easing: 'ease-in', fill: 'forwards' });
      const loaded = !newEl.querySelector(':scope > [aria-busy="true"]') && !newEl.querySelector('.page[aria-busy="true"]');
      try {
        if (loaded) anims.push(...effectFor(exiting.to).enter({ ...base, layer: newEl, delay: enterAt, ms: ms - enterAt } as WindCtx));
        else run(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: ms - enterAt, delay: enterAt, easing: 'ease-out', fill: 'backwards' });
      } catch (e) { console.error('Wind enter failed', e); }
    } else if (mode === 'fade') {
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: ms * 0.6, easing: 'ease-in', fill: 'forwards' });
      run(newEl, [{ opacity: 0, transform: 'translate3d(0,6px,0)' }, { opacity: 1, transform: 'translate3d(0,0,0)' }],
        { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
    } else {
      run(oldEl, [{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'linear', fill: 'forwards' });
      run(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'linear', fill: 'backwards' });
    }
    const t = window.setTimeout(() => setExiting((e) => (e?.id === id ? null : e)), ms);
    return () => { window.clearTimeout(t); anims.forEach((a) => a.cancel()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitId]);

  const layer = (layerKey: string, el: ReactElement | null, value: LocCtx, old: boolean) => (
    <div
      key={layerKey}
      ref={old ? oldRef : newRef}
      className={old ? 'pt-layer pt-old' : 'pt-layer pt-cur'}
      inert={old || undefined}
      aria-hidden={old || undefined}
    >
      <LocationContext.Provider value={value}>
        <Suspense fallback={old ? null : pageFallback}>{el}</Suspense>
      </LocationContext.Provider>
    </div>
  );

  return (
    <div ref={stageRef} className={exiting ? `pt-stage pt-animating pt-${exiting.mode}` : 'pt-stage'}>
      {exiting && layer(exiting.layerKey, exiting.el, exiting.loc, true)}
      {layer(layerKeyFor(path), outlet, locCtx, false)}
    </div>
  );
}
