// Similar Songs — "two currents".
// EXIT: the page cracks along its middle. A bright seam flashes across, then everything in the top half
// shears off up-right and everything in the bottom half shears off down-right (opposing skews/spins).
// Pieces nearest the seam tear away first, the outer ones follow, so the crack visibly widens.
// ENTER: two currents merge. Top-half pieces sweep in from the upper-left, bottom-half pieces from the
// lower-left; the outer ones land first and the seam closes last, each with a small overshoot.
import type { WindCtx, WindEffect } from '../types';
import { play, EASE_IN, EASE_OUT } from '../helpers';

interface Piece { el: HTMLElement; r: DOMRect; base: string; op: number }

const ATOMIC = new Set(['BUTTON', 'A', 'IMG', 'SVG', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'H1', 'H2', 'H3', 'H4', 'P', 'SPAN', 'CANVAS', 'VIDEO']);

/** Visible blocks of the page, split down until each is at most `maxH` tall (coarser if there would be too many). READ-ONLY. */
function findPieces(ctx: WindCtx, cap = 40): Piece[] {
  const v = ctx.view;
  const root = ctx.layer.querySelector<HTMLElement>(':scope > .page') ?? ctx.layer;
  const collect = (maxH: number) => {
    const out: { el: HTMLElement; r: DOMRect }[] = [];
    const walk = (el: Element, depth: number) => {
      for (const c of Array.from(el.children)) {
        if (!(c instanceof HTMLElement) && !(c instanceof SVGElement)) continue;
        const r = c.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.bottom < v.top || r.top > v.bottom || r.right < v.left || r.left > v.right) continue;
        const atomic = ATOMIC.has(c.tagName.toUpperCase()) || c.children.length === 0 || depth > 7;
        if (atomic || r.height <= maxH) out.push({ el: c as HTMLElement, r });
        else walk(c, depth + 1);
        if (out.length > cap * 3) return;
      }
    };
    walk(root, 0);
    return out;
  };
  let maxH = v.height * 0.2;
  let list = collect(maxH);
  for (let i = 0; i < 3 && list.length > cap; i++) { maxH *= 1.8; list = collect(maxH); }
  list.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left));
  return list.slice(0, cap).map(({ el, r }) => {
    const cs = getComputedStyle(el);
    return { el, r, base: cs.transform && cs.transform !== 'none' ? cs.transform : '', op: Number(cs.opacity) || 1 };
  });
}

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Thin bright seam across the middle of the view (exit layer only — it is thrown away afterwards). */
function seam(ctx: WindCtx, list: Animation[], midY: number) {
  const lr = ctx.layer.getBoundingClientRect();
  const line = document.createElement('div');
  line.setAttribute('aria-hidden', 'true');
  Object.assign(line.style, {
    position: 'absolute', left: `${ctx.view.left - lr.left}px`, width: `${ctx.view.width}px`, top: `${midY - lr.top - 1}px`, height: '3px',
    background: 'linear-gradient(90deg, transparent, var(--gale-white, #fff) 12%, var(--gale-sky, #bfe6ff) 60%, transparent)',
    boxShadow: '0 0 14px 2px var(--gale-teal, #7fd6e0)', transformOrigin: 'left center', pointerEvents: 'none', zIndex: '5',
  } as Partial<CSSStyleDeclaration>);
  ctx.layer.appendChild(line);
  play(list, line, [
    { transform: 'scaleX(0) scaleY(1)', opacity: 0 },
    { transform: 'scaleX(1) scaleY(1.6)', opacity: 1, offset: 0.25 },
    { transform: 'scaleX(1) scaleY(0.4)', opacity: 0 },
  ], { delay: ctx.delay, duration: Math.round(ctx.ms * 0.55), easing: 'cubic-bezier(.2,.8,.3,1)' });
}

const effect: WindEffect = {
  exit: (ctx) => {
    const l: Animation[] = [];
    const v = ctx.view, ms = ctx.ms, R = ctx.rand;
    const pieces = findPieces(ctx);
    const mid = v.top + v.height / 2;
    if (!pieces.length) {
      play(l, ctx.layer, [{ transform: 'translate3d(0,0,0) skewY(0deg)', opacity: 1 }, { transform: `translate3d(${v.width * 0.5}px,${-v.height * 0.2}px,0) skewY(-10deg)`, opacity: 0 }], { delay: ctx.delay, duration: ms, easing: EASE_IN });
      return l;
    }
    seam(ctx, l, mid);
    for (const p of pieces) {
      const d = clamp((p.r.top + p.r.height / 2 - mid) / (v.height / 2), -1, 1);
      const dir = d < 0 ? -1 : 1; // -1 = top current (up-right), 1 = bottom current (down-right)
      const a = Math.abs(d);
      const lead = Math.round(ms * (a * 0.34 + R() * 0.05));
      const dur = Math.max(60, ms - lead);
      const tx = v.width * (0.55 + 0.5 * R()) + p.r.width * 0.3;
      const ty = dir * v.height * (0.16 + 0.34 * a + 0.12 * R());
      const sk = -dir * (16 + 14 * R());
      const rot = dir * (8 + 22 * R()) * (R() < 0.18 ? -1 : 1);
      const crack = dir * (5 + 9 * (1 - a));
      const tf = (x: number, y: number, skx: number, sky: number, r: number, s: number) =>
        `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) skewX(${skx.toFixed(2)}deg) skewY(${sky.toFixed(2)}deg) rotate(${r.toFixed(2)}deg) scale(${s.toFixed(3)}) ${p.base}`;
      play(l, p.el, [
        { transform: tf(0, 0, 0, 0, 0, 1), opacity: p.op, easing: 'cubic-bezier(.3,.6,.4,1)' },
        { transform: tf(v.width * 0.015, crack, sk * 0.15, dir * 3, rot * 0.05, 1), opacity: p.op, offset: 0.16, easing: EASE_IN },
        { transform: tf(tx * 0.45, ty * 0.4, sk * 0.7, dir * 7, rot * 0.5, 0.97), opacity: p.op, offset: 0.6, easing: 'linear' },
        { transform: tf(tx, ty, sk, dir * 11, rot, 0.86), opacity: 0 },
      ], { delay: ctx.delay + lead, duration: dur });
    }
    return l;
  },

  enter: (ctx) => {
    const l: Animation[] = [];
    const v = ctx.view, ms = ctx.ms, R = ctx.rand;
    const pieces = findPieces(ctx);
    const mid = v.top + v.height / 2;
    if (!pieces.length) {
      play(l, ctx.layer, [{ transform: 'translate3d(-60px,0,0)', opacity: 0 }, { transform: 'translate3d(0,0,0)', opacity: 1 }], { delay: ctx.delay, duration: ms, easing: EASE_OUT, fill: 'backwards' });
      return l;
    }
    for (const p of pieces) {
      const d = clamp((p.r.top + p.r.height / 2 - mid) / (v.height / 2), -1, 1);
      const dir = d < 0 ? -1 : 1; // -1 = top current (from upper-left), 1 = bottom current (from lower-left)
      const a = Math.abs(d);
      const lead = Math.round(ms * ((1 - a) * 0.3 + R() * 0.06)); // outer pieces land first, the seam closes last
      const dur = Math.max(60, ms - lead);
      const fx = -(v.width * (0.4 + 0.35 * R()) + p.r.width * 0.3);
      const fy = dir * v.height * (0.18 + 0.3 * a + 0.1 * R());
      const sk = dir * (14 + 12 * R());
      const rot = -dir * (8 + 16 * R());
      const tf = (x: number, y: number, skx: number, r: number, s: number) =>
        `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) skewX(${skx.toFixed(2)}deg) rotate(${r.toFixed(2)}deg) scale(${s.toFixed(3)}) ${p.base}`;
      play(l, p.el, [
        { transform: tf(fx, fy, sk, rot, 0.9), opacity: 0, easing: EASE_OUT },
        { transform: tf(fx * 0.25, fy * 0.2, sk * 0.3, rot * 0.25, 0.97), opacity: p.op, offset: 0.4, easing: 'cubic-bezier(.2,.7,.4,1)' },
        { transform: tf(8 + 8 * R(), -dir * (3 + 3 * R()), -sk * 0.12, -rot * 0.06, 1.01), opacity: p.op, offset: 0.74, easing: 'cubic-bezier(.4,0,.3,1)' },
        { transform: tf(0, 0, 0, 0, 1), opacity: p.op },
      ], { delay: ctx.delay + lead, duration: dur, fill: 'backwards' });
    }
    return l;
  },
};
export default effect;
