// HOME — "Falling leaves".
// Exit: every card peels off like a leaf caught by the gust — lifts at one edge, then flips and
// tumbles in 3D up and to the right with a flutter, one after another from the top-left. The giant
// greeting bursts letter by letter, each letter spinning away on its own arc.
// Enter: cards drift in from the left like leaves settling (sway, dip, tiny bounce on landing);
// the greeting slams in from the left, hyper-slanted, and snaps upright to its normal slant.
import type { WindEffect } from '../types';
import { splitLetters } from '../helpers';
import { pick, measure, rankBy, rest, restExit, restEnter, L3, SK, slot, go, root, pseudoBase, stripe, ensure } from './hsl-kit';
import type { Piece } from './hsl-kit';

const HEADER = '.drift-home > .row:first-child';
const GREETING = [`${HEADER} h1`, '.drift-home h1', 'h1'];
const TOP = [`${HEADER} .eyebrow, ${HEADER} form[role="search"]`, '.page > .row:first-child > * > *'];
const HEADS = ['.section-head h2, section[aria-label] > h2', 'section h2'];
const CARDS = [
  [
    'section[aria-label="Your go-tos"] div[style*="display: grid"] > *',
    'section[aria-label="Jump into a playlist"] div[style*="display: grid"] > *',
    'section[aria-label="Recently played"] div[style*="display: grid"] > *',
    'section[aria-label="Your week"] div[style*="display: grid"] > *',
    'section[aria-label="What is Smart Flow"] div[style*="flex-wrap"] > *',
    '.grid-tiles > *',
  ].join(', '),
  'section div[style*="grid"] > *, [role="listitem"]',
  'section > *:not(.section-head)',
  '.page > *',
];

const EXIT_EASE = 'cubic-bezier(.45,.05,.75,.6)';

const effect: WindEffect = {
  exit: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const vw = ctx.view.width, vh = ctx.view.height;

    // 1) pick (reads)
    const h1 = pick(ctx, GREETING, 1);
    const top = pick(ctx, TOP, 4, h1);
    const heads = pick(ctx, HEADS, 8, [...h1, ...top]);
    const cards = pick(ctx, CARDS, 32, [...h1, ...top, ...heads]);
    // 2) split the greeting (writes; exit layer is a throwaway copy)
    const letterEls = h1.length ? splitLetters(h1[0], 60) : [];
    const solid = letterEls.length ? [] : h1; // greeting with no text: fly it as a whole
    // 3) measure everything (reads)
    const L = measure(ctx, letterEls);
    const C = measure(ctx, [...solid, ...top, ...heads, ...cards]);
    const taken = [...letterEls, ...solid, ...top, ...heads, ...cards];
    const RS = measure(ctx, rest(ctx, R, taken, 20));
    const stripeEl = pseudoBase(R.querySelector<HTMLElement>(HEADER));

    // 4) animate (writes)
    // Greeting: letters blast off left → right, each on its own spinning arc.
    rankBy(L, (p) => p.x + p.y * 0.2);
    for (const p of L) {
      const a = ctx.rand(), b = ctx.rand(), c = ctx.rand();
      const dx = 140 + a * Math.min(520, vw * 0.45) + (1 - p.x) * vw * 0.3;
      const dy = -(90 + b * Math.min(380, vh * 0.55));
      const apex = dy * (0.75 + c * 0.35) - 30;
      const spin = (c < 0.2 ? -1 : 1) * (300 + a * 520);
      const ry = (b - 0.5) * 300;
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(-6 - b * 8, 10 + c * 8, 0, 0, ry * 0.05, -spin * 0.03, 0.92, p.base), opacity: p.op, offset: 0.12 }, // wind-up crouch
        { transform: L3(dx * 0.35, apex, 60, 0, ry * 0.5, spin * 0.45, 1.25, p.base), opacity: p.op, offset: 0.5 },
        { transform: L3(dx, dy * 0.85, 0, 0, ry, spin, 0.6, p.base), opacity: 0 },
      ], { ...slot(ctx, p.order * 0.32, 0.6), easing: 'cubic-bezier(.4,.1,.7,.7)' }, false);
    }

    // Cards: leaves peeling off, flipping and fluttering up-right, staggered from the top-left.
    rankBy(C, (p) => p.x * 0.6 + p.y * 0.4);
    for (const p of C) leafOut(p);
    function leafOut(p: Piece) {
      const s = ctx.rand(), t = ctx.rand(), u = ctx.rand();
      const dx = (1 - p.x) * vw + p.r.width * 0.6 + 120 + s * 240;
      const dy = -(0.3 + t * 0.5) * vh - p.r.height * 0.4 - p.y * vh * 0.2;
      const spin = (u < 0.3 ? -1 : 1) * (160 + s * 320);
      const rx = (t < 0.5 ? 1 : -1) * (220 + u * 260);
      const ry = (s - 0.5) * 160;
      const fl = 20 + u * 46; // flutter amplitude
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(dx * 0.02, -10 - t * 12, 40, -20 * Math.sign(rx), ry * 0.15, -5 + s * 3, 1.03, p.base), opacity: p.op, offset: 0.14 }, // edge peels up
        { transform: L3(dx * 0.2 + fl, dy * 0.16, 90, rx * 0.25, ry * 0.6, spin * 0.2, 1, p.base), opacity: p.op, offset: 0.38 },
        { transform: L3(dx * 0.46 - fl * 0.8, dy * 0.44 + fl * 0.5, 70, rx * 0.55, -ry * 0.4, spin * 0.5, 0.95, p.base), opacity: p.op, offset: 0.62 },
        { transform: L3(dx * 0.74 + fl * 0.5, dy * 0.72, 30, rx * 0.8, ry * 0.3, spin * 0.8, 0.85, p.base), opacity: p.op * 0.7, offset: 0.82 },
        { transform: L3(dx, dy, 0, rx, ry, spin, 0.7, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.04 + p.order * 0.4, 0.56), easing: EXIT_EASE }, false);
    }

    restExit(ctx, list, RS, 0.08, 0.35, 0.45);
    stripe(ctx, list, stripeEl, false, 0.1, 0.45);
    return ensure(ctx, list, false);
  },

  enter: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const v = ctx.view;

    const h1 = pick(ctx, GREETING, 1);
    const top = pick(ctx, TOP, 4, h1);
    const heads = pick(ctx, HEADS, 8, [...h1, ...top]);
    const cards = pick(ctx, CARDS, 32, [...h1, ...top, ...heads]);
    const G = measure(ctx, h1);
    const T = measure(ctx, top);
    const Hd = measure(ctx, heads);
    const C = measure(ctx, cards);
    const RS = measure(ctx, rest(ctx, R, [...h1, ...top, ...heads, ...cards], 20));
    const stripeEl = pseudoBase(R.querySelector<HTMLElement>(HEADER));

    // Greeting slam: rockets in from off-screen left, hyper-slanted and stretched, overshoots, snaps back.
    for (const p of G) {
      const x0 = -(p.r.right - v.left + 140);
      go(list, p.el, [
        { transform: SK(x0, 0, -38, 1.5, p.base), opacity: 0, easing: 'cubic-bezier(.3,.7,.35,1)' },
        { transform: SK(30, 0, 12, 0.93, p.base), opacity: p.op, offset: 0.55, easing: 'ease-in-out' },
        { transform: SK(-9, 0, -4, 1.02, p.base), opacity: p.op, offset: 0.76, easing: 'ease-in-out' },
        { transform: SK(2, 0, 1, 1, p.base), opacity: p.op, offset: 0.9 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.04, 0.55), true);
    }
    // Date chip / search box / section headings: smaller slams trailing the greeting.
    const slams = [...T, ...Hd];
    rankBy(slams, (p) => p.y * 0.7 + p.x * 0.3);
    for (const p of slams) {
      const x0 = -(p.r.right - v.left + 60 + ctx.rand() * 80);
      go(list, p.el, [
        { transform: SK(x0, 0, -30, 1.3, p.base), opacity: 0, easing: 'cubic-bezier(.3,.7,.35,1)' },
        { transform: SK(16, 0, 8, 0.96, p.base), opacity: p.op, offset: 0.6 },
        { transform: SK(-4, 0, -2, 1, p.base), opacity: p.op, offset: 0.82 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.08 + p.order * 0.3, 0.5), true);
    }
    // Cards: leaves riding the wind in from the left, swaying down and settling with a little bounce.
    rankBy(C, (p) => p.x * 0.6 + p.y * 0.4);
    for (const p of C) {
      const a = ctx.rand(), b = ctx.rand();
      const x0 = -(p.r.right - v.left + 50 + a * 160);
      const y0 = -(40 + b * 100);
      const tilt = 18 + a * 22;
      go(list, p.el, [
        { transform: L3(x0, y0, 0, 55, -25, -tilt, 0.9, p.base), opacity: 0, easing: 'cubic-bezier(.25,.6,.4,1)' },
        { transform: L3(x0 * 0.2, y0 * 0.15 + 16, 30, -14, 10, 7 + b * 5, 1, p.base), opacity: p.op, offset: 0.45, easing: 'ease-in-out' }, // sway, dipping low
        { transform: L3(12 + a * 10, -7, 10, 6, -4, -3, 1, p.base), opacity: p.op, offset: 0.66, easing: 'ease-in-out' }, // float up past the spot
        { transform: L3(-4, 3, 0, -2, 1, 1.5, 1, p.base), opacity: p.op, offset: 0.82, easing: 'ease-in-out' }, // land
        { transform: L3(1.5, -1, 0, 0, 0, -0.5, 1, p.base), opacity: p.op, offset: 0.92 }, // little bounce
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.1 + p.order * 0.34, 0.56), true);
    }

    restEnter(ctx, list, RS, 0.05, 0.4, 0.5);
    stripe(ctx, list, stripeEl, true, 0.2, 0.5);
    return ensure(ctx, list, true);
  },
};
export default effect;
