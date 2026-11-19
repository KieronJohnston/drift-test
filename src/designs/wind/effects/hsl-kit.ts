// Shared toolkit for the Home / Search / Library wind effects (hsl = home-search-library).
// Pattern used by every phase: 1) pick elements (reads), 2) split letters (exit only, writes),
// 3) measure everything (one batch of reads), 4) start animations (writes only).
import type { WindCtx } from '../types';
import { inView, outermost } from '../helpers';

export interface Piece {
  el: HTMLElement;
  r: DOMRect;
  /** The element's own CSS transform (Gale skews lots of things); appended to every keyframe so nothing jumps. */
  base: string;
  /** Natural opacity. */
  op: number;
  /** Centre within the visible area, 0..1. */
  x: number;
  y: number;
  /** Position in the gust sequence, 0..1 (set by rankBy). */
  order: number;
}

const tiny = (r: DOMRect) => r.width < 4 || r.height < 4;
const n = (v: number) => Math.round(v * 100) / 100;

export const root = (ctx: WindCtx): HTMLElement => ctx.layer.querySelector<HTMLElement>('.page') ?? ctx.layer;

const related = (a: HTMLElement, b: HTMLElement) => a === b || a.contains(b) || b.contains(a);

/**
 * Visible elements for the first selector (in a fallback chain) that finds any, outermost only,
 * excluding anything nested in / containing an element of `taken`. Capped at `max`.
 */
export function pick(ctx: WindCtx, selectors: string | string[], max: number, taken: HTMLElement[] = []): HTMLElement[] {
  for (const s of Array.isArray(selectors) ? selectors : [selectors]) {
    let els: HTMLElement[];
    try { els = inView(ctx, s, max * 3); } catch { continue; }
    els = outermost(els).filter((e) => !taken.some((t) => related(t, e)) && !tiny(e.getBoundingClientRect()));
    if (els.length) return els.slice(0, max);
  }
  return [];
}

/** Read rects, CSS transform and opacity of all elements (call before starting any animation). */
export function measure(ctx: WindCtx, els: HTMLElement[]): Piece[] {
  const v = ctx.view;
  return els.map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const o = parseFloat(cs.opacity);
    return {
      el, r,
      base: cs.transform && cs.transform !== 'none' ? cs.transform : '',
      op: Number.isFinite(o) ? o : 1,
      x: (r.left + r.width / 2 - v.left) / v.width,
      y: (r.top + r.height / 2 - v.top) / v.height,
      order: 0,
    };
  });
}

/** Give each piece its place (0..1) in the gust by sorting on `key`. */
export function rankBy(ps: Piece[], key: (p: Piece) => number): Piece[] {
  const s = [...ps].sort((a, b) => key(a) - key(b));
  s.forEach((p, i) => { p.order = s.length > 1 ? i / (s.length - 1) : 0; });
  return ps;
}

/**
 * Visible elements under `rootEl` that are not part of any piece: containers holding pieces are
 * descended into, everything else is a "rest" leaf. Keeps the page from popping where specific
 * selectors found nothing.
 */
export function rest(ctx: WindCtx, rootEl: HTMLElement, taken: HTMLElement[], max = 24): HTMLElement[] {
  const out: HTMLElement[] = [];
  const v = ctx.view;
  const walk = (el: Element, depth: number) => {
    for (const c of Array.from(el.children)) {
      if (out.length >= max) return;
      if (!(c instanceof HTMLElement)) continue;
      if (taken.some((t) => t.contains(c))) continue;
      const r = c.getBoundingClientRect();
      if (tiny(r) || r.bottom < v.top || r.top > v.bottom || r.right < v.left || r.left > v.right) continue;
      if (taken.some((t) => c.contains(t))) { if (depth < 8) walk(c, depth + 1); }
      else out.push(c);
    }
  };
  walk(rootEl, 0);
  return out;
}

/** Same transform-function list on every keyframe so big rotations interpolate per function (no matrix shortcuts). */
export function L3(tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sc = 1, base = ''): string {
  return `perspective(800px) translate3d(${n(tx)}px, ${n(ty)}px, ${n(tz)}px) rotateX(${n(rx)}deg) rotateY(${n(ry)}deg) rotateZ(${n(rz)}deg) scale(${n(sc)})${base ? ` ${base}` : ''}`;
}

/** Flat slide/skew/stretch list for slams and swipes. */
export function SK(tx = 0, ty = 0, k = 0, sx = 1, base = ''): string {
  return `translate3d(${n(tx)}px, ${n(ty)}px, 0px) skewX(${n(k)}deg) scaleX(${n(sx)})${base ? ` ${base}` : ''}`;
}

/** Timing window as fractions of the phase, clamped so it always ends by delay + ms. */
export function slot(ctx: WindCtx, start: number, len: number): { delay: number; duration: number } {
  const s = Math.max(0, Math.min(start, 0.95));
  const l = Math.max(0.05, Math.min(len, 1 - s));
  return { delay: Math.round(ctx.delay + s * ctx.ms), duration: Math.max(1, Math.floor(l * ctx.ms)) };
}

/** Start an animation. Exit pieces hold their end state; enter pieces only fill backwards (nothing stays stuck). */
export function go(list: Animation[], el: Element, frames: Keyframe[], o: KeyframeAnimationOptions, enter: boolean): void {
  if (typeof (el as HTMLElement).animate !== 'function') return;
  try { list.push((el as HTMLElement).animate(frames, { fill: enter ? 'backwards' : 'forwards', ...o })); } catch { /* ignore */ }
}

/** Generic gust for leftovers on exit: skew-slide up-right and vanish, sweeping left → right. */
export function restExit(ctx: WindCtx, list: Animation[], ps: Piece[], at = 0.1, spread = 0.35, len = 0.45): void {
  rankBy(ps, (p) => p.x * 0.7 + p.y * 0.3);
  for (const p of ps) {
    const a = ctx.rand(), b = ctx.rand();
    const dx = 90 + a * 160 + (1 - p.x) * ctx.view.width * 0.25;
    go(list, p.el, [
      { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      { transform: SK(dx * 0.15, -4, -14, 1.06, p.base), opacity: p.op, offset: 0.3 },
      { transform: SK(dx, -(14 + b * 40), -28, 1.2, p.base), opacity: 0 },
    ], { ...slot(ctx, at + p.order * spread, len), easing: 'cubic-bezier(.5,0,.8,.5)' }, false);
  }
}

/** Generic gust for leftovers on enter: skew-slide in from the left and settle exactly in place. */
export function restEnter(ctx: WindCtx, list: Animation[], ps: Piece[], at = 0, spread = 0.35, len = 0.5): void {
  rankBy(ps, (p) => p.x * 0.6 + p.y * 0.4);
  for (const p of ps) {
    const a = ctx.rand();
    go(list, p.el, [
      { transform: SK(-(70 + a * 90), 6, -16, 1.08, p.base), opacity: 0 },
      { transform: SK(6, 0, 3, 0.99, p.base), opacity: p.op, offset: 0.7 },
      { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
    ], { ...slot(ctx, at + p.order * spread, len), easing: 'cubic-bezier(.2,.8,.3,1)' }, true);
  }
}

/** Read an element's ::after transform (Gale's slanted accent stripes). Null if there is none. */
export function pseudoBase(el: HTMLElement | null): { el: HTMLElement; base: string } | null {
  if (!el) return null;
  const cs = getComputedStyle(el, '::after');
  if (!cs.content || cs.content === 'none') return null;
  return { el, base: cs.transform && cs.transform !== 'none' ? cs.transform : '' };
}

/** Swipe a ::after stripe out to the right (exit) or in from the left (enter). */
export function stripe(ctx: WindCtx, list: Animation[], s: { el: HTMLElement; base: string } | null, enter: boolean, at: number, len: number): void {
  if (!s) return;
  const far = ctx.view.width * 1.2;
  const frames: Keyframe[] = enter
    ? [{ transform: SK(-far, 0, -30, 2.2, s.base), opacity: 0 }, { transform: SK(12, 0, 4, 0.98, s.base), opacity: 1, offset: 0.75 }, { transform: SK(0, 0, 0, 1, s.base), opacity: 1 }]
    : [{ transform: SK(0, 0, 0, 1, s.base), opacity: 1 }, { transform: SK(-14, 0, 8, 0.9, s.base), opacity: 1, offset: 0.2 }, { transform: SK(far, -20, -30, 2.4, s.base), opacity: 0 }];
  go(list, s.el, frames, { ...slot(ctx, at, len), easing: enter ? 'cubic-bezier(.2,.8,.3,1)' : 'cubic-bezier(.6,0,.8,.4)', pseudoElement: '::after' }, enter);
}

/** Safety net: if nothing was animated, move the whole layer so the page never just pops. */
export function ensure(ctx: WindCtx, list: Animation[], enter: boolean): Animation[] {
  if (list.length) return list;
  go(list, ctx.layer, enter
    ? [{ transform: SK(-60, 0, -10), opacity: 0 }, { transform: SK(0, 0, 0), opacity: 1 }]
    : [{ transform: SK(0, 0, 0), opacity: 1 }, { transform: SK(ctx.view.width * 0.15, -16, -12), opacity: 0 }],
  { ...slot(ctx, 0, 1), easing: enter ? 'cubic-bezier(.2,.8,.3,1)' : 'cubic-bezier(.55,0,.85,.35)' }, enter);
  return list;
}
