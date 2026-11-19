// SEARCH — "Crosswind".
// Exit: a hard crosswind rips the headings apart letter by letter; the letters shoot off sideways
// in a steep X (odd letters climb, even letters dive), spinning. Artist circles roll away like
// tumbleweeds (real rolling: rotation matches distance travelled, with shrinking hops), tiles
// cartwheel after them, genre chips flutter off like confetti, the search bar stretches and is
// torn off to the right, result rows are shoved sideways.
// Enter: the search bar slides in fast with a skewed overshoot; circles and tiles roll in from the
// left and rock to a stop; chips are blown in as confetti and snap into place; headings cut in on
// alternating steep angles.
import type { WindEffect } from '../types';
import { splitLetters } from '../helpers';
import { pick, measure, rankBy, rest, restExit, restEnter, L3, SK, slot, go, root, ensure } from './hsl-kit';
import type { Piece } from './hsl-kit';

const BAR = ['div:has(> #search-box)', '#search-box', 'form[role="search"], input[type="search"]'];
const HEADS = ['.section-head h2', 'section h2'];
const CIRCLES = [
  'section[aria-label="Artists you play most"] div[style*="display: grid"] > button, section[aria-label="Artists"] .grid-tiles > *',
];
const TILES = [
  'section[aria-label="Browse by mood"] .grid-tiles > *, section[aria-label="Albums"] .grid-tiles > *, .grid-tiles > *',
];
const CHIPS = ['section[aria-label="Your top genres"] .pill', '.tabs > .pill'];
const ROWS = ['.list-row, [role="listitem"]'];
const FALLBACK = ['section > *:not(.section-head)', '.page > *'];

const effect: WindEffect = {
  exit: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const vw = ctx.view.width;

    const bar = pick(ctx, BAR, 1);
    const heads = pick(ctx, HEADS, 8, bar);
    let taken = [...bar, ...heads];
    const circles = pick(ctx, CIRCLES, 14, taken); taken = [...taken, ...circles];
    const tiles = pick(ctx, TILES, 10, taken); taken = [...taken, ...tiles];
    const chips = pick(ctx, CHIPS, 16, taken); taken = [...taken, ...chips];
    const rows = pick(ctx, ROWS, 16, taken); taken = [...taken, ...rows];
    const misc = taken.length > heads.length + bar.length ? [] : pick(ctx, FALLBACK, 16, taken);
    taken = [...taken, ...misc];

    // Split headings into letters (exit copy only), sharing a ~90 letter budget.
    let budget = 90;
    const letterEls: HTMLElement[] = [];
    const solidHeads: HTMLElement[] = [];
    for (const h of heads) {
      const got = budget > 0 ? splitLetters(h, Math.min(30, budget)) : [];
      budget -= got.length;
      if (got.length) letterEls.push(...got); else solidHeads.push(h);
    }

    const Lt = measure(ctx, letterEls);
    const B = measure(ctx, bar);
    const Ci = measure(ctx, circles);
    const Ti = measure(ctx, tiles);
    const Ch = measure(ctx, chips);
    const Rw = measure(ctx, [...rows, ...solidHeads, ...misc]);
    const RS = measure(ctx, rest(ctx, R, [...taken, ...letterEls], 20));

    // Letters: crosswind X — alternate letters climb / dive at a steep angle while racing right.
    rankBy(Lt, (p) => p.y * 0.5 + p.x * 0.5);
    Lt.forEach((p, i) => {
      const a = ctx.rand(), b = ctx.rand();
      const up = i % 2 === 0 ? -1 : 1;
      const dx = (1 - p.x) * vw * 0.6 + 220 + a * 320;
      const dy = up * (dx * (0.55 + b * 0.35)); // steep crossing (~30–45°)
      const spin = up * (240 + a * 480);
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(-8, -up * 6, 0, 0, 0, -spin * 0.04, 1.15, p.base), opacity: p.op, offset: 0.14 }, // braced against the gust
        { transform: L3(dx * 0.4, dy * 0.32, 40, up * 40, 0, spin * 0.4, 1.2, p.base), opacity: p.op, offset: 0.5 },
        { transform: L3(dx, dy, 0, up * 120, 0, spin, 0.5, p.base), opacity: 0 },
      ], { ...slot(ctx, p.order * 0.35, 0.55), easing: 'cubic-bezier(.5,0,.75,.5)' }, false);
    });

    // Search bar: stretched, skewed, and torn off to the right.
    for (const p of B) {
      go(list, p.el, [
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
        { transform: SK(-24, 0, 14, 0.94, p.base), opacity: p.op, offset: 0.18 },
        { transform: SK(vw * 0.25, -6, -34, 1.35, p.base), opacity: p.op, offset: 0.5 },
        { transform: SK(vw * 1.1, -24, -50, 1.8, p.base), opacity: 0 },
      ], { ...slot(ctx, 0, 0.55), easing: 'cubic-bezier(.55,0,.8,.45)' }, false);
    }

    // Tumbleweeds: circles roll right (rotation = distance / circumference), hopping lower each bounce.
    const roll = (p: Piece, cartwheel: boolean, at: number) => {
      const a = ctx.rand(), b = ctx.rand();
      const dist = (1 - p.x) * vw + p.r.width + 160 + a * 260;
      const deg = (dist / (Math.PI * Math.max(40, p.r.width))) * 360 * (cartwheel ? 0.6 : 1);
      const h = 50 + b * 70 + (cartwheel ? 20 : 0);
      const xs = [0, 0.1, 0.26, 0.42, 0.58, 0.74, 0.88, 1];
      const ys = [0, -h, 0, -h * 0.6, 0, -h * 0.32, 0, -h * 0.2];
      const ops = [1, 1, 1, 1, 1, 0.9, 0.6, 0];
      go(list, p.el, xs.map((f, k) => ({
        transform: L3(dist * f, ys[k], 0, 0, cartwheel ? 0 : (b - 0.5) * 40 * f, deg * f, cartwheel ? 1 - f * 0.25 : 1, p.base),
        opacity: p.op * ops[k],
        offset: k / (xs.length - 1),
        easing: ys[k] === 0 ? 'cubic-bezier(.3,.6,.5,1)' : 'cubic-bezier(.5,0,.7,.4)', // leave ground fast, fall back faster
      })), { ...slot(ctx, at, 0.6), easing: 'cubic-bezier(.45,0,.75,.75)' }, false);
    };
    rankBy(Ci, (p) => p.x * 0.7 + p.y * 0.3);
    for (const p of Ci) roll(p, false, 0.04 + p.order * 0.3);
    rankBy(Ti, (p) => p.x * 0.7 + p.y * 0.3);
    for (const p of Ti) roll(p, true, 0.1 + p.order * 0.28);

    // Confetti chips: burst on a fan of angles, flipping and zig-zagging.
    rankBy(Ch, (p) => p.x);
    for (const p of Ch) {
      const a = ctx.rand(), b = ctx.rand(), c = ctx.rand();
      const ang = (-75 + a * 85) * (Math.PI / 180); // up-right fan
      const d = 260 + b * Math.min(520, vw * 0.5);
      const dx = Math.cos(ang) * d + 80, dy = Math.sin(ang) * d;
      const zz = 18 + c * 30;
      const rx = (c < 0.5 ? 1 : -1) * (360 + b * 360), rz = (a < 0.5 ? -1 : 1) * (180 + c * 540);
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(dx * 0.05, -16 - c * 18, 50, rx * 0.1, 20, rz * 0.08, 1.15, p.base), opacity: p.op, offset: 0.15 },
        { transform: L3(dx * 0.35 + zz, dy * 0.35, 80, rx * 0.4, -30, rz * 0.4, 1, p.base), opacity: p.op, offset: 0.45 },
        { transform: L3(dx * 0.68 - zz, dy * 0.7 + zz * 0.5, 40, rx * 0.72, 25, rz * 0.7, 0.9, p.base), opacity: p.op * 0.8, offset: 0.72 },
        { transform: L3(dx, dy + 30, 0, rx, 0, rz, 0.6, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.06 + p.order * 0.3, 0.55), easing: 'cubic-bezier(.3,.3,.6,.8)' }, false);
    }

    // Rows (results), solid headings, fallback blocks: shoved hard sideways with a crosswind slant.
    rankBy(Rw, (p) => p.y * 0.8 + p.x * 0.2);
    Rw.forEach((p, i) => {
      const a = ctx.rand();
      const up = i % 2 === 0 ? -1 : 1;
      const dx = vw * (0.8 + a * 0.4);
      go(list, p.el, [
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
        { transform: SK(-12, 0, 10, 0.98, p.base), opacity: p.op, offset: 0.2 },
        { transform: SK(dx, up * dx * 0.3, -35, 1.3, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.05 + p.order * 0.35, 0.5), easing: 'cubic-bezier(.6,0,.8,.4)' }, false);
    });

    restExit(ctx, list, RS, 0.06, 0.35, 0.45);
    return ensure(ctx, list, false);
  },

  enter: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const v = ctx.view;

    const bar = pick(ctx, BAR, 1);
    const heads = pick(ctx, HEADS, 8, bar);
    let taken = [...bar, ...heads];
    const circles = pick(ctx, CIRCLES, 14, taken); taken = [...taken, ...circles];
    const tiles = pick(ctx, TILES, 10, taken); taken = [...taken, ...tiles];
    const chips = pick(ctx, CHIPS, 16, taken); taken = [...taken, ...chips];
    const rows = pick(ctx, ROWS, 16, taken); taken = [...taken, ...rows];
    const misc = taken.length > heads.length + bar.length ? [] : pick(ctx, FALLBACK, 16, taken);
    taken = [...taken, ...misc];

    const B = measure(ctx, bar);
    const Hd = measure(ctx, heads);
    const Ci = measure(ctx, circles);
    const Ti = measure(ctx, tiles);
    const Ch = measure(ctx, chips);
    const Rw = measure(ctx, [...rows, ...misc]);
    const RS = measure(ctx, rest(ctx, R, taken, 20));

    // Search bar: fast skewed slide with overshoot.
    for (const p of B) {
      const x0 = -(p.r.right - v.left + 80);
      go(list, p.el, [
        { transform: SK(x0, 0, -40, 1.4, p.base), opacity: 0, easing: 'cubic-bezier(.2,.75,.3,1)' },
        { transform: SK(34, 0, 14, 0.95, p.base), opacity: p.op, offset: 0.5, easing: 'ease-in-out' },
        { transform: SK(-10, 0, -5, 1.02, p.base), opacity: p.op, offset: 0.72, easing: 'ease-in-out' },
        { transform: SK(3, 0, 1.5, 1, p.base), opacity: p.op, offset: 0.88 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0, 0.5), true);
    }

    // Headings cut in on alternating steep crossing angles.
    rankBy(Hd, (p) => p.y);
    Hd.forEach((p, i) => {
      const up = i % 2 === 0 ? 1 : -1;
      const x0 = -(p.r.right - v.left + 60);
      go(list, p.el, [
        { transform: SK(x0, up * Math.abs(x0) * 0.35, -30, 1.25, p.base), opacity: 0, easing: 'cubic-bezier(.25,.7,.3,1)' },
        { transform: SK(14, -up * 4, 8, 0.97, p.base), opacity: p.op, offset: 0.65 },
        { transform: SK(-3, 0, -2, 1, p.base), opacity: p.op, offset: 0.85 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.06 + p.order * 0.3, 0.5), true);
    });

    // Circles / tiles roll in from the left, hops shrinking, rock back and stop.
    const rollIn = (p: Piece, cartwheel: boolean, at: number) => {
      const a = ctx.rand();
      const dist = p.r.right - v.left + 80 + a * 160;
      const deg = (dist / (Math.PI * Math.max(40, p.r.width))) * 360 * (cartwheel ? 0.5 : 1);
      const h = 40 + a * 40;
      const rock = cartwheel ? 4 : 10;
      const keys: [number, number, number, number][] = [ // [offset, x-fraction left to travel, y, opacity]
        [0, 1, -h * 0.5, 0], [0.22, 0.6, 0, 1], [0.4, 0.32, -h * 0.45, 1], [0.56, 0.12, 0, 1], [0.68, 0.03, -h * 0.12, 1],
      ];
      const frames: Keyframe[] = keys.map(([o, f, y, op]) => ({
        transform: L3(-dist * f, y, 0, 0, 0, -deg * f, 1, p.base), opacity: p.op * op, offset: o,
        easing: y === 0 ? 'cubic-bezier(.3,.6,.5,1)' : 'cubic-bezier(.5,0,.7,.4)',
      }));
      frames.push(
        { transform: L3(8, 0, 0, 0, 0, rock, 1, p.base), opacity: p.op, offset: 0.8, easing: 'ease-in-out' }, // overshoots...
        { transform: L3(-2, 0, 0, 0, 0, -rock * 0.3, 1, p.base), opacity: p.op, offset: 0.92, easing: 'ease-in-out' }, // ...rocks back
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op, offset: 1 },
      );
      go(list, p.el, frames, { ...slot(ctx, at, 0.6), easing: 'cubic-bezier(.2,.6,.4,1)' }, true);
    };
    rankBy(Ci, (p) => p.x * 0.7 + p.y * 0.3);
    for (const p of Ci) rollIn(p, false, 0.06 + p.order * 0.32);
    rankBy(Ti, (p) => p.x * 0.7 + p.y * 0.3);
    for (const p of Ti) rollIn(p, true, 0.12 + p.order * 0.28);

    // Chips: confetti blown in, tumbling, snapping flat into place with a pop.
    rankBy(Ch, (p) => p.x);
    for (const p of Ch) {
      const a = ctx.rand(), b = ctx.rand(), c = ctx.rand();
      const x0 = -(240 + a * 360), y0 = (b - 0.5) * 220;
      const rz = (c < 0.5 ? -1 : 1) * (180 + a * 360), rx = 180 + b * 360;
      go(list, p.el, [
        { transform: L3(x0, y0, 60, rx, 30, rz, 0.6, p.base), opacity: 0, easing: 'cubic-bezier(.2,.7,.3,1)' },
        { transform: L3(x0 * 0.25, y0 * 0.3 - 20, 40, rx * 0.25, -15, rz * 0.2, 1.05, p.base), opacity: p.op, offset: 0.5, easing: 'ease-in-out' },
        { transform: L3(6, 4, 0, -10, 0, -4, 1.12, p.base), opacity: p.op, offset: 0.78, easing: 'ease-in-out' },
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.1 + p.order * 0.3, 0.55), true);
    }

    // Result rows / fallback blocks: whipped in sideways on alternating slants.
    rankBy(Rw, (p) => p.y * 0.8 + p.x * 0.2);
    Rw.forEach((p, i) => {
      const up = i % 2 === 0 ? 1 : -1;
      const x0 = -(p.r.right - v.left + 40);
      go(list, p.el, [
        { transform: SK(x0, up * 40, -24, 1.15, p.base), opacity: 0, easing: 'cubic-bezier(.2,.8,.3,1)' },
        { transform: SK(8, 0, 4, 1, p.base), opacity: p.op, offset: 0.7 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.08 + p.order * 0.36, 0.45), true);
    });

    restEnter(ctx, list, RS, 0.04, 0.4, 0.5);
    return ensure(ctx, list, true);
  },
};
export default effect;
