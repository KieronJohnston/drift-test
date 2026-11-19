// LIBRARY — "Loose papers".
// Exit: the rows lift off one sheet at a time, top to bottom, like a stack of loose papers caught
// by the wind — each sheet lifts toward you, tilts (alternating left/right), and sails up-right,
// flipping as it goes. The page title and tabs go early; the detail header (cover + title block)
// is whisked away last, the cover spinning off like a thrown record.
// Enter: rows are dealt in from the left one after another like playing cards and snap flat into
// place; the header cover is flicked in spinning, and the title block slams in slanted.
import type { WindEffect } from '../types';
import { pick, measure, rankBy, rest, restExit, restEnter, L3, SK, slot, go, root, ensure } from './hsl-kit';

const DETAIL_HEAD = 'section[aria-label="Details"] > div[style*="border-bottom"]';
const COVER = [`${DETAIL_HEAD} > :first-child`, 'section[aria-label="Details"] > :first-child > :first-child'];
const HEAD_TEXT = [`${DETAIL_HEAD} > :last-child > *`, 'section[aria-label="Details"] > :first-child > :last-child'];
const TITLE = ['.page > .row:first-child > *', '.page > :first-child', 'h1'];
const TABS = ['[role="tablist"] > *'];
const ROWS = ['.cv-row, .list-row, [role="listitem"]', 'section > * > *', '.page > * > *'];

const effect: WindEffect = {
  exit: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const vw = ctx.view.width, vh = ctx.view.height;

    const cover = pick(ctx, COVER, 1);
    const headText = pick(ctx, HEAD_TEXT, 6, cover);
    let taken = [...cover, ...headText];
    const title = pick(ctx, TITLE, 3, taken); taken = [...taken, ...title];
    const tabs = pick(ctx, TABS, 8, taken); taken = [...taken, ...tabs];
    const rows = pick(ctx, ROWS, 36, taken); taken = [...taken, ...rows];

    const Co = measure(ctx, cover);
    const Ht = measure(ctx, headText);
    const Ti = measure(ctx, [...title, ...tabs]);
    const Rw = measure(ctx, rows);
    const RS = measure(ctx, rest(ctx, R, taken, 20));

    // Sheets: strictly top → bottom (sidebar and detail rows interleave by height).
    rankBy(Rw, (p) => p.y + p.x * 0.08);
    Rw.forEach((p, i) => {
      const a = ctx.rand(), b = ctx.rand(), c = ctx.rand();
      const side = i % 2 === 0 ? 1 : -1;
      const dx = (1 - p.x) * vw * 0.8 + p.r.width * 0.5 + 160 + a * 240;
      const dy = -(0.25 + b * 0.45) * vh - p.y * vh * 0.25;
      const rz = side * (10 + c * 18);
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(4, -8, 60, 14, -side * 6, side * 3, 1.04, p.base), opacity: p.op, offset: 0.18 }, // the sheet lifts off the stack
        { transform: L3(dx * 0.25, dy * 0.12 - 10, 90, 24, -side * 18, rz * 0.6, 1.03, p.base), opacity: p.op, offset: 0.45 }, // slides out, catching air
        { transform: L3(dx * 0.6, dy * 0.55, 60, 50 + c * 30, side * 25, rz + side * 20, 0.95, p.base), opacity: p.op * 0.85, offset: 0.72 },
        { transform: L3(dx, dy, 0, 90 + c * 60, side * 40, rz + side * 50, 0.85, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.08 + p.order * 0.38, 0.52), easing: 'cubic-bezier(.4,0,.7,.6)' }, false);
    });

    // Title + tabs: flicked away early, skew-stretched.
    rankBy(Ti, (p) => p.x * 0.6 + p.y * 0.4);
    for (const p of Ti) {
      const a = ctx.rand();
      const dx = (1 - p.x) * vw + p.r.width + 100 + a * 160;
      go(list, p.el, [
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
        { transform: SK(-12, 2, 10, 0.97, p.base), opacity: p.op, offset: 0.2 },
        { transform: SK(dx, -(40 + a * 120), -34, 1.4, p.base), opacity: 0 },
      ], { ...slot(ctx, p.order * 0.2, 0.45), easing: 'cubic-bezier(.6,0,.8,.4)' }, false);
    }

    // Detail header goes last: text block pieces whip off, cover spins away like a thrown record.
    rankBy(Ht, (p) => p.y);
    for (const p of Ht) {
      const a = ctx.rand();
      const dx = (1 - p.x) * vw + p.r.width + 120 + a * 200;
      go(list, p.el, [
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
        { transform: SK(-16, 0, 12, 0.96, p.base), opacity: p.op, offset: 0.22 },
        { transform: SK(dx, -(60 + a * 140), -40, 1.5, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.4 + p.order * 0.12, 0.45), easing: 'cubic-bezier(.6,0,.8,.4)' }, false);
    }
    for (const p of Co) {
      const dx = (1 - p.x) * vw + p.r.width + 160;
      const dy = -(0.4 * vh + p.r.height * 0.5);
      go(list, p.el, [
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
        { transform: L3(-20, 10, 0, 10, -20, -14, 0.95, p.base), opacity: p.op, offset: 0.2 }, // wind-up
        { transform: L3(dx * 0.4, dy * 0.3, 120, 30, 20, 260, 1.1, p.base), opacity: p.op, offset: 0.55 },
        { transform: L3(dx, dy, 0, 55, 35, 720, 0.6, p.base), opacity: 0 },
      ], { ...slot(ctx, 0.44, 0.52), easing: 'cubic-bezier(.45,0,.7,.7)' }, false);
    }

    restExit(ctx, list, RS, 0.06, 0.35, 0.45);
    return ensure(ctx, list, false);
  },

  enter: (ctx) => {
    const list: Animation[] = [];
    const R = root(ctx);
    const v = ctx.view;

    const cover = pick(ctx, COVER, 1);
    const headText = pick(ctx, HEAD_TEXT, 6, cover);
    let taken = [...cover, ...headText];
    const title = pick(ctx, TITLE, 3, taken); taken = [...taken, ...title];
    const tabs = pick(ctx, TABS, 8, taken); taken = [...taken, ...tabs];
    const rows = pick(ctx, ROWS, 36, taken); taken = [...taken, ...rows];

    const Co = measure(ctx, cover);
    const Ht = measure(ctx, headText);
    const Ti = measure(ctx, [...title, ...tabs]);
    const Rw = measure(ctx, rows);
    const RS = measure(ctx, rest(ctx, R, taken, 20));

    // Title, tabs, header text: slanted slams from the left (tabs dealt like small cards).
    const slams = [...Ti, ...Ht];
    rankBy(slams, (p) => p.y * 0.7 + p.x * 0.3);
    for (const p of slams) {
      const x0 = -(p.r.right - v.left + 60 + ctx.rand() * 60);
      go(list, p.el, [
        { transform: SK(x0, 0, -32, 1.35, p.base), opacity: 0, easing: 'cubic-bezier(.25,.7,.3,1)' },
        { transform: SK(18, 0, 9, 0.96, p.base), opacity: p.op, offset: 0.6, easing: 'ease-in-out' },
        { transform: SK(-5, 0, -2, 1.01, p.base), opacity: p.op, offset: 0.82 },
        { transform: SK(0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, p.order * 0.3, 0.5), true);
    }

    // Cover: flicked in from the upper left, spinning flat onto its spot.
    for (const p of Co) {
      const x0 = -(p.r.right - v.left + 120);
      go(list, p.el, [
        { transform: L3(x0, -120, 0, 40, -30, -540, 0.7, p.base), opacity: 0, easing: 'cubic-bezier(.2,.7,.3,1)' },
        { transform: L3(10, 6, 0, -6, 4, 8, 1.04, p.base), opacity: p.op, offset: 0.7, easing: 'ease-in-out' },
        { transform: L3(-2, 0, 0, 1, 0, -2, 1, p.base), opacity: p.op, offset: 0.88 },
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.08, 0.55), true);
    }

    // Rows: dealt from the left one after another, flying flat-ish, snapping into place.
    rankBy(Rw, (p) => p.y + p.x * 0.08);
    for (const p of Rw) {
      const a = ctx.rand();
      const x0 = -(p.r.right - v.left + 40 + a * 80);
      const rz = -(6 + a * 8);
      go(list, p.el, [
        { transform: L3(x0, -30 - a * 30, 40, 18, 28, rz, 0.96, p.base), opacity: 0, easing: 'cubic-bezier(.15,.75,.25,1)' },
        { transform: L3(12, 0, 0, -4, -3, 1.5, 1.01, p.base), opacity: p.op, offset: 0.72, easing: 'ease-in-out' }, // slides just past...
        { transform: L3(-3, 0, 0, 1, 0, -0.4, 1, p.base), opacity: p.op, offset: 0.88, easing: 'ease-out' }, // ...and snaps back
        { transform: L3(0, 0, 0, 0, 0, 0, 1, p.base), opacity: p.op },
      ], slot(ctx, 0.12 + p.order * 0.45, 0.42), true);
    }

    restEnter(ctx, list, RS, 0.04, 0.4, 0.5);
    return ensure(ctx, list, true);
  },
};
export default effect;
