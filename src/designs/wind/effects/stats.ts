// Gale "stats" wind effect.
// EXIT — an updraft: the giant minutes number cracks into slanted shards that shoot up and spin
//   away; stat blocks, genre segments, heatmap rows, tiles and habit rows crouch, then get sucked
//   upward with a scaleY stretch, bottom of the screen first.
// ENTER — the dashboard grows like a bar graph (pieces rise from below, bottom-anchored scaleY
//   with an overshoot, sweeping left→right), the big number slams down from above and lands with
//   a squash + screen shake, and the four stat counters pop up off the impact.
import type { WindCtx, WindEffect } from '../types';
import { inView, outermost, play, EASE_IN, EASE_OUT, EASE_BACK } from '../helpers';

const NUM = '.drift-stats section[aria-label="Summary"] > div:first-child > .head';
const BLOCKS = '.drift-stats section[aria-label="Summary"] > div:nth-child(2) > div';
const PIECES = [
  '.drift-stats > div:first-child > div',
  '.drift-stats div[role="status"]',
  '.drift-stats section[aria-label="Summary"] > div:first-child > .muted',
  BLOCKS,
  '.drift-stats section[aria-label="Genre mix"] [role="img"] > div',
  '.drift-stats section[aria-label="Genre mix"] [role="img"] + div > div',
  '.drift-stats .section-head',
  '.drift-stats section > div[style*="grid"] > *',
  '.drift-stats .recent-card',
  '.drift-stats section[aria-label="When you listen"] .row',
  '.drift-stats section[aria-label="When you listen"] > .muted',
  '.drift-stats section[aria-label="When you listen"] > .faint',
  '.drift-stats section[aria-label="Habits"] > div:not(.section-head)',
].join(',');
// Empty stats page (no plays yet): its heading, text blocks and the little decorative bars.
const FALLBACK = '.page > h1, .page > div > div, .page [aria-hidden] > div, .page > .row > *, .page > button';

/** The element's own CSS transform, so motion can be composed in front of it (Gale skews almost everything). */
const baseOf = (el: HTMLElement) => { const t = getComputedStyle(el).transform; return t && t !== 'none' ? ` ${t}` : ''; };
/** Same function list in every keyframe so the browser interpolates component-wise (big spins survive). */
const T = (b: string, x = 0, y = 0, r = 0, sx = 1, sy = 1) =>
  `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(1)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})${b}`;
const sign = (rand: () => number) => (rand() < 0.5 ? -1 : 1);

function pieces(ctx: WindCtx, exclude?: Element | null): HTMLElement[] {
  let els = ctx.layer.querySelector('.drift-stats') || ctx.layer.classList.contains('drift-stats') ? outermost(inView(ctx, PIECES, 70)) : [];
  if (!els.length) els = outermost(inView(ctx, FALLBACK, 50));
  return exclude ? els.filter((el) => el !== exclude && !el.contains(exclude)) : els;
}

const effect: WindEffect = {
  exit(ctx) {
    const l: Animation[] = [];
    const { ms, delay, rand } = ctx;
    const v = ctx.view;
    const num = inView(ctx, NUM, 1)[0] ?? null;
    const list = pieces(ctx, num);

    // ---- read everything first ----
    const items = list.map((el) => ({ el, r: el.getBoundingClientRect(), b: baseOf(el) }))
      .sort((a, z) => z.r.bottom - a.r.bottom) // bottom of the screen goes first
      .slice(0, 40);
    let shard: { parent: HTMLElement; prevPos: string; left: number; top: number; w: number; h: number; r: DOMRect; b: string; pct: number } | null = null;
    if (num?.parentElement) {
      const parent = num.parentElement;
      const prevPos = parent.style.position;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      // The .head box spans the column; the digits only fill part of it, so cut only across the digits.
      const range = document.createRange();
      range.selectNodeContents(num);
      const textW = range.getBoundingClientRect().width;
      const w = num.offsetWidth || 1;
      const pct = textW > 0 ? Math.min(100, ((textW + 16) / w) * 100) : 100;
      shard = { parent, prevPos, left: num.offsetLeft, top: num.offsetTop, w, h: num.offsetHeight, r: num.getBoundingClientRect(), b: baseOf(num), pct };
    }

    if (!items.length && !shard) {
      // Nothing recognisable: lift the whole page straight up.
      play(l, ctx.layer, [{ transform: T(''), opacity: 1 }, { transform: T('', 0, -v.height * 0.4, 0, 0.9, 1.4), opacity: 0 }], { delay, duration: ms, easing: EASE_IN });
      return l;
    }

    // ---- updraft: crouch, stretch, get sucked off the top ----
    const n = items.length;
    items.forEach(({ el, r, b }, i) => {
      const rank = n > 1 ? i / (n - 1) : 0;
      const start = Math.min(0.5, rank * 0.42 + rand() * 0.06);
      const dur = Math.max(0.4, 1 - start);
      const dy = -(r.bottom - v.top) - 60 - rand() * v.height * 0.35;
      const dx = (rand() - 0.35) * 110;
      const rot = sign(rand) * (4 + rand() * 18);
      play(l, el, [
        { transform: T(b), opacity: 1 },
        { transform: T(b, dx * 0.04, 8 + rand() * 6, 0, 1.06, 0.84), opacity: 1, offset: 0.2 },
        { transform: T(b, dx * 0.45, dy * 0.32, rot * 0.4, 0.84, 1.75), opacity: 0.95, offset: 0.6 },
        { transform: T(b, dx, dy, rot, 0.62, 2.3), opacity: 0 },
      ], { delay: delay + start * ms, duration: dur * ms, easing: 'cubic-bezier(.45,0,.8,.5)' });
    });

    // ---- the minutes number cracks into slanted shards that shoot up ----
    if (num && shard) {
      const s = shard;
      const k = 4 + Math.floor(rand() * 2);
      const slant = (9 + rand() * 6) * (s.pct / 100);
      const cuts = [-25];
      for (let i = 1; i < k; i++) cuts.push((s.pct * i) / k + (rand() - 0.5) * s.pct * 0.09);
      cuts.push(125);
      // x on a slanted cut at height y (%), the cut passes through c at mid-height.
      const ex = (c: number, y: number) => c + slant * (0.5 - (y + 30) / 160) * 1.6;
      const polys: { pts: [number, number][]; mid: number; yMid: number }[] = [];
      const split = 1 + Math.floor(rand() * (k - 1)); // one slice also cracks across
      for (let i = 0; i < k; i++) {
        const a = cuts[i], z = cuts[i + 1], mid = (Math.max(a, 0) + Math.min(z, s.pct)) / 2;
        if (i === split) {
          const yl = 38 + rand() * 24, yr = 62 - rand() * 24;
          polys.push({ pts: [[ex(a, -30), -30], [ex(z, -30), -30], [ex(z, yr), yr], [ex(a, yl), yl]], mid, yMid: 20 });
          polys.push({ pts: [[ex(a, yl), yl], [ex(z, yr), yr], [ex(z, 130), 130], [ex(a, 130), 130]], mid, yMid: 80 });
        } else {
          polys.push({ pts: [[ex(a, -30), -30], [ex(z, -30), -30], [ex(z, 130), 130], [ex(a, 130), 130]], mid, yMid: 50 });
        }
      }
      const prevOpacity = num.style.opacity;
      const clones: HTMLElement[] = polys.map(({ pts }) => {
        const c = num.cloneNode(true) as HTMLElement;
        Object.assign(c.style, {
          position: 'absolute', left: `${s.left}px`, top: `${s.top}px`, width: `${s.w}px`, height: `${s.h}px`,
          margin: '0', pointerEvents: 'none', willChange: 'transform, opacity',
          clipPath: `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(',')})`,
        });
        c.setAttribute('aria-hidden', 'true');
        return c;
      });
      clones.forEach((c) => s.parent.appendChild(c));
      num.style.opacity = '0';
      const restore = () => {
        clones.forEach((c) => c.remove());
        num.style.opacity = prevOpacity;
        s.parent.style.position = s.prevPos;
      };
      const flyUp = -(s.r.bottom - v.top) - 140;
      clones.forEach((c, i) => {
        const p = polys[i];
        const side = Math.max(-1, Math.min(1, (p.mid - s.pct / 2) / (s.pct / 2))); // -1 left … 1 right
        const start = 0.02 + i * 0.025 + rand() * 0.03;
        const dur = Math.max(0.5, 0.97 - start);
        const dx = side * (70 + rand() * 180) + (rand() - 0.5) * 40;
        const dy = flyUp - rand() * v.height * 0.55 - (p.yMid < 50 ? 60 : 0);
        const rot = (side === 0 ? sign(rand) : Math.sign(side)) * (120 + rand() * 300);
        const a = play(l, c, [
          { transform: T(s.b), opacity: 1, easing: EASE_OUT },
          // the crack: pieces jolt apart, the lower ones dip
          { transform: T(s.b, side * 10, p.yMid > 60 ? 7 : -5, side * 4, 1, 1), opacity: 1, offset: 0.16, easing: 'linear' },
          { transform: T(s.b, side * 18, p.yMid > 60 ? 4 : -14, side * 7, 1.02, 1.02), opacity: 1, offset: 0.28, easing: EASE_IN },
          { transform: T(s.b, dx, dy, rot, 0.8, 1.25), opacity: 0 },
        ], { delay: delay + start * ms, duration: dur * ms, easing: 'linear' });
        if (i === 0 && a) a.addEventListener('cancel', restore, { once: true });
      });
    }
    return l;
  },

  enter(ctx) {
    const l: Animation[] = [];
    const { ms, delay, rand } = ctx;
    const v = ctx.view;
    const num = inView(ctx, NUM, 1)[0] ?? null;
    const blocks = new Set(inView(ctx, BLOCKS, 8));
    const list = pieces(ctx, num).slice(0, 40);

    // ---- read ----
    const items = list.map((el) => {
      const cs = getComputedStyle(el);
      const oy = parseFloat(cs.transformOrigin.split(' ')[1] ?? '0') || 0;
      return { el, r: el.getBoundingClientRect(), b: cs.transform && cs.transform !== 'none' ? ` ${cs.transform}` : '', h: el.offsetHeight, oy };
    });
    const numInfo = num ? { r: num.getBoundingClientRect(), b: baseOf(num) } : null;
    const summary = num?.closest('section') as HTMLElement | null;
    const summaryB = summary ? baseOf(summary) : '';

    if (!items.length && !numInfo) {
      play(l, ctx.layer, [{ transform: T('', 0, 60, 0, 1, 0.9), opacity: 0 }, { transform: T(''), opacity: 1 }], { delay, duration: ms, easing: EASE_BACK, fill: 'backwards' });
      return l;
    }

    // Impact moment of the slam, as a fraction of the phase.
    const slamStart = 0.06, slamDur = Math.min(0.7, 0.94 - slamStart), impact = slamStart + slamDur * 0.48;

    // ---- bars grow from the bottom (graph sweep left→right, top→bottom) ----
    let bi = 0;
    for (const { el, r, b, h, oy } of items) {
      // bottom-anchored scaleY without touching transform-origin: shift by (h - originY)·(1 - s)
      const g = (s: number) => (h - oy) * (1 - s);
      const xf = Math.min(1, Math.max(0, (r.left - v.left) / v.width));
      const yf = Math.min(1, Math.max(0, (r.top - v.top) / v.height));
      const isBlock = blocks.has(el);
      const start = isBlock && numInfo ? impact - 0.04 + bi++ * 0.06 : 0.04 + 0.42 * (0.55 * xf + 0.45 * yf) + rand() * 0.05;
      const dur = Math.min(isBlock ? 0.45 : 0.55, 1 - start);
      const lift = isBlock ? 70 : 34 + rand() * 30;
      play(l, el, [
        { transform: T(b, 0, lift + g(0.02), 0, 0.92, 0.02), opacity: 0 },
        { transform: T(b, 0, g(1.16) - (isBlock ? 10 : 4), 0, 0.97, 1.16), opacity: 1, offset: 0.55 },
        { transform: T(b, 0, g(0.94), 0, 1.02, 0.94), offset: 0.78 },
        { transform: T(b, 0, 0, 0, 1, 1), opacity: 1 },
      ], { delay: delay + start * ms, duration: Math.max(0.2, dur) * ms, easing: EASE_OUT, fill: 'backwards' });
    }

    // ---- the big number slams down and lands with an impact bounce ----
    if (num && numInfo) {
      const { r, b } = numInfo;
      const drop = -(r.bottom - v.top) - 80 - v.height * 0.15;
      const tilt = -6 - rand() * 6;
      play(l, num, [
        { transform: T(b, -20, drop, tilt, 1.3, 1.3), opacity: 0, easing: EASE_IN },
        { opacity: 1, offset: 0.14 },
        { transform: T(b, 0, 0, 0, 1.2, 0.7), offset: 0.48, easing: EASE_OUT },
        { transform: T(b, 0, -22, 1.5, 0.93, 1.12), offset: 0.66, easing: 'ease-in-out' },
        { transform: T(b, 0, 0, 0, 1.05, 0.95), offset: 0.84, easing: 'ease-out' },
        { transform: T(b), opacity: 1 },
      ], { delay: delay + slamStart * ms, duration: slamDur * ms, easing: 'linear', fill: 'backwards' });
      // screen shake on the summary row at the moment of impact
      if (summary) {
        const shake = Math.min(0.24, 1 - impact);
        play(l, summary, [
          { transform: T(summaryB, 0, 0) },
          { transform: T(summaryB, -9, 7), offset: 0.15 },
          { transform: T(summaryB, 7, -4), offset: 0.35 },
          { transform: T(summaryB, -4, 2), offset: 0.6 },
          { transform: T(summaryB, 2, 0), offset: 0.8 },
          { transform: T(summaryB, 0, 0) },
        ], { delay: delay + impact * ms, duration: shake * ms, easing: 'linear', fill: 'none' });
      }
    }
    return l;
  },
};
export default effect;
