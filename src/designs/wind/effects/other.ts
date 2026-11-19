// Settings, Import, Account, Artist, Album, 404 — "paper peel".
// EXIT: the page curls up like a sheet of paper and is whisked away. Each top-level section lifts from its
// bottom-left corner (3D rotateX/rotateY around its top-right corner, with a skew for the curl), then gets
// flung up-right while spinning. Sections peel in order from the bottom-left of the page upward.
// ENTER: a fresh sheet slides in from the left and unfurls flat (rotateY -35deg -> 0 with perspective and a
// slight overshoot), while its sections settle into place with a short stagger.
import type { WindCtx, WindEffect } from '../types';
import { play, EASE_IN, EASE_OUT } from '../helpers';

interface Section { el: HTMLElement; r: DOMRect; base: string; op: number; ox: number; oy: number }

const pageRoot = (ctx: WindCtx) => ctx.layer.querySelector<HTMLElement>(':scope > .page') ?? (ctx.layer.firstElementChild as HTMLElement | null) ?? ctx.layer;

/** Top-level page sections inside the view (expanding a lone giant section into its children). READ-ONLY. */
function findSections(ctx: WindCtx, cap = 14): Section[] {
  const v = ctx.view;
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !(r.bottom < v.top || r.top > v.bottom || r.right < v.left || r.left > v.right) ? r : null;
  };
  let list: { el: HTMLElement; r: DOMRect }[] = [];
  const add = (parent: Element) => {
    for (const c of Array.from(parent.children)) {
      if (!(c instanceof HTMLElement)) continue;
      const r = visible(c);
      if (r) list.push({ el: c, r });
    }
  };
  add(pageRoot(ctx));
  // Too few pieces for a peel: split the tallest one that has children (twice at most).
  for (let i = 0; i < 2 && list.length < 3; i++) {
    const big = list.filter((s) => s.el.children.length > 1).sort((a, b) => b.r.height - a.r.height)[0];
    if (!big) break;
    list = list.filter((s) => s !== big);
    add(big.el);
  }
  list.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left));
  return list.slice(0, cap).map(({ el, r }) => {
    const cs = getComputedStyle(el);
    const [ox, oy] = (cs.transformOrigin || '').split(' ').map((n) => parseFloat(n));
    return {
      el, r, base: cs.transform && cs.transform !== 'none' ? cs.transform : '', op: Number(cs.opacity) || 1,
      ox: Number.isFinite(ox) ? ox : r.width / 2, oy: Number.isFinite(oy) ? oy : r.height / 2,
    };
  });
}

const effect: WindEffect = {
  exit: (ctx) => {
    const l: Animation[] = [];
    const v = ctx.view, ms = ctx.ms, R = ctx.rand;
    let secs = findSections(ctx);
    if (!secs.length) {
      const r = ctx.layer.getBoundingClientRect();
      secs = [{ el: ctx.layer, r, base: '', op: 1, ox: r.width / 2, oy: r.height / 2 }];
    }
    // Peel order: bottom-left first, working up and to the right.
    const score = (s: Section) => (s.r.top + s.r.height / 2 - v.top) / v.height - 0.35 * ((s.r.left + s.r.width / 2 - v.left) / v.width);
    const order = [...secs].sort((a, b) => score(b) - score(a));
    const n = order.length;
    order.forEach((s, i) => {
      const lead = Math.round(ms * (n > 1 ? (i / (n - 1)) * 0.38 : 0) + ms * 0.03 * R());
      const dur = Math.max(80, ms - lead);
      // Pivot = the section's top-right corner, measured from its own transform origin.
      const px = s.r.width - s.ox, py = -s.oy;
      const fx = v.width * (0.55 + 0.35 * R()) + s.r.width * 0.25;
      const fy = -(v.height * (0.45 + 0.3 * R()) + (s.r.top - v.top) * 0.3);
      const spin = -(14 + 26 * R());
      const persp = Math.round(Math.max(700, Math.min(1600, s.r.width * 1.6)));
      const tf = (x: number, y: number, z: number, rx: number, ry: number, rz: number, sk: number, sc: number) =>
        `perspective(${persp}px) translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) translate(${px.toFixed(1)}px,${py.toFixed(1)}px) ` +
        `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg) skewY(${sk.toFixed(2)}deg) scale(${sc.toFixed(3)}) ` +
        `translate(${(-px).toFixed(1)}px,${(-py).toFixed(1)}px) ${s.base}`;
      play(l, s.el, [
        { transform: tf(0, 0, 0, 0, 0, 0, 0, 1), opacity: s.op, easing: 'cubic-bezier(.4,0,.6,1)' },
        // The corner lifts: the sheet curls toward the viewer.
        { transform: tf(v.width * 0.01, -8, 30, 16 + 8 * R(), 22 + 10 * R(), spin * 0.08, -4, 1), opacity: s.op, offset: 0.3, easing: EASE_IN },
        // Caught by the wind: thrown up-right, folding over.
        { transform: tf(fx * 0.4, fy * 0.3, 80, 38, 52, spin * 0.5, -8, 0.95), opacity: s.op, offset: 0.65, easing: 'cubic-bezier(.3,0,.8,.6)' },
        { transform: tf(fx, fy, 120, 62 + 10 * R(), 78, spin, -12, 0.8), opacity: 0 },
      ], { delay: ctx.delay + lead, duration: dur });
    });
    return l;
  },

  enter: (ctx) => {
    const l: Animation[] = [];
    const v = ctx.view, ms = ctx.ms, R = ctx.rand;
    const secs = findSections(ctx);
    // The sheet: slides in from the left and unfurls flat around its left edge.
    const sheetMs = Math.round(ms * 0.78);
    const sx = -(v.width * (0.3 + 0.1 * R()));
    const sheet = (x: number, ry: number, rz: number) => `perspective(1600px) translate3d(${x.toFixed(1)}px,0,0) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;
    play(l, ctx.layer, [
      { transform: sheet(sx, -35, -2), opacity: 0, transformOrigin: 'left center', easing: EASE_OUT },
      { transform: sheet(sx * 0.15, -8, -0.4), opacity: 1, transformOrigin: 'left center', offset: 0.5, easing: 'cubic-bezier(.3,.6,.4,1)' },
      { transform: sheet(10, 3, 0.2), opacity: 1, transformOrigin: 'left center', offset: 0.8, easing: 'cubic-bezier(.4,0,.3,1)' },
      { transform: sheet(0, 0, 0), opacity: 1, transformOrigin: 'left center' },
    ], { delay: ctx.delay, duration: sheetMs, fill: 'backwards' });
    // Its sections settle with a short stagger.
    const n = secs.length;
    const step = n > 1 ? Math.min(ms * 0.07, (ms * 0.35) / (n - 1)) : 0;
    secs.forEach((s, i) => {
      const lead = Math.round(ms * 0.18 + i * step);
      const dur = Math.max(80, ms - lead);
      const fx = -(36 + 40 * R());
      const tf = (x: number, y: number, sk: number, r: number) =>
        `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) skewX(${sk.toFixed(2)}deg) rotate(${r.toFixed(2)}deg) ${s.base}`;
      play(l, s.el, [
        { transform: tf(fx, 14, 8, -1.5), opacity: 0, easing: EASE_OUT },
        { transform: tf(6, -2, -1.5, 0.3), opacity: s.op, offset: 0.72, easing: 'cubic-bezier(.4,0,.3,1)' },
        { transform: tf(0, 0, 0, 0), opacity: s.op },
      ], { delay: ctx.delay + lead, duration: dur, fill: 'backwards' });
    });
    return l;
  },
};
export default effect;
