// Gale "now playing" wind effect (full-screen route; driven by ScreenTransition, not PageTransition).
// EXIT — a vortex opens near the middle of the screen: the tilted cover spins down a spiral into it
//   with two ghost echoes trailing behind, the title breaks into letters that spiral in after it,
//   the rest of the page is pulled in and the controls go last.
// ENTER — the vortex spits the cover back out: it spins out from a point, overshoots past its tilt
//   and settles; the title slams in skewed from the left; tabs, lyrics and controls are blown in.
import type { WindCtx, WindEffect } from '../types';
import { inView, outermost, splitLetters, play, EASE_OUT, EASE_BACK } from '../helpers';

const COVER = '.drift-nowplaying > div:nth-child(2) > div:first-child > div:first-child';
const COVER_EMPTY = '.drift-nowplaying > div:nth-child(2) > div:first-child';
const OTHERS = [
  '.drift-nowplaying > .row:first-child > *',
  '.drift-nowplaying h1 + .muted',
  '.drift-nowplaying h1 ~ .row',
  '.drift-nowplaying [role="tablist"] > button',
  '.drift-nowplaying [role="tabpanel"] [data-line]',
  '.drift-nowplaying [role="tabpanel"] .queue-row',
  '.drift-nowplaying > div:nth-child(2) > .muted',
  '.drift-nowplaying > div:nth-child(2) > .row > *',
  '.drift-nowplaying > div:nth-child(3) > div:first-child',
  '.drift-nowplaying > div:nth-child(3) .icon-btn',
].join(',');

const baseOf = (el: Element) => { const t = getComputedStyle(el).transform; return t && t !== 'none' ? ` ${t}` : ''; };
const T = (b: string, x = 0, y = 0, r = 0, s = 1, k = 0) =>
  `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(1)}deg) skewX(${k.toFixed(1)}deg) scale(${s.toFixed(3)})${b}`;
const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Where the vortex sits: around the middle of the visible area, nudged at random. */
function vortex(ctx: WindCtx) {
  const v = ctx.view;
  return { x: v.left + v.width * (0.5 + (ctx.rand() - 0.5) * 0.16), y: v.top + v.height * (0.46 + (ctx.rand() - 0.5) * 0.1) };
}

/** Keyframes along a shrinking spiral from P (element centre) into V. `toLocal` maps a screen offset into the element's parent space. */
function spiral(b: string, P: { x: number; y: number }, V: { x: number; y: number }, o: {
  turns: number; dir: number; spin: number; end: number; steps: number; alpha?: number; toLocal?: (x: number, y: number) => [number, number];
}): Keyframe[] {
  const dx = P.x - V.x, dy = P.y - V.y;
  const R = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx);
  const frames: Keyframe[] = [];
  const alpha = o.alpha ?? 1;
  for (let i = 0; i <= o.steps; i++) {
    const t = i / o.steps;
    const r = R * Math.pow(1 - t, 1.25);
    const a = a0 + o.dir * o.turns * Math.PI * 2 * t;
    let ox = V.x + r * Math.cos(a) - P.x, oy = V.y + r * Math.sin(a) - P.y;
    if (o.toLocal) [ox, oy] = o.toLocal(ox, oy);
    const s = 1 - (1 - o.end) * Math.pow(t, 1.4);
    frames.push({ transform: T(b, ox, oy, o.spin * t, s), opacity: alpha * (t < 0.72 ? 1 : 1 - (t - 0.72) / 0.28), offset: t });
  }
  return frames;
}

const effect: WindEffect = {
  exit(ctx) {
    const l: Animation[] = [];
    const { ms, delay, rand } = ctx;
    const V = vortex(ctx);
    const dir = rand() < 0.5 ? 1 : -1;
    const cover = inView(ctx, COVER, 1)[0] ?? inView(ctx, COVER_EMPTY, 1)[0] ?? null;
    const title = inView(ctx, '.drift-nowplaying h1', 1)[0] ?? null;
    const root = ctx.layer.querySelector<HTMLElement>('.drift-nowplaying');
    const controls = root && root.children.length >= 3 ? root.children[2] : null;
    const others = outermost(inView(ctx, OTHERS, 50))
      .filter((el) => el !== cover && !el.contains(cover) && !(title && el.contains(title)) && !(cover && cover.contains(el)))
      .slice(0, 34);

    if (!cover && !title && !others.length) {
      play(l, ctx.layer, spiral('', centre(ctx.view), V, { turns: 0.25, dir, spin: dir * 40, end: 0.2, steps: 4 }), { delay, duration: ms, easing: 'cubic-bezier(.5,0,.9,.5)' });
      return l;
    }

    // ---- DOM prep (exit layer is thrown away; undone if the animation is cancelled) ----
    const letters = title ? splitLetters(title, 70) : [];
    const echoes: HTMLElement[] = [];
    let undo = () => {};
    if (cover?.parentElement && ms >= 500) {
      const parent = cover.parentElement;
      const cs = getComputedStyle(cover);
      const inner = cover.querySelector('[aria-hidden]');
      const radius = inner ? getComputedStyle(inner).borderRadius : '0';
      const prev = { pos: parent.style.position, cpos: cover.style.position, cz: cover.style.zIndex };
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      if (cs.position === 'static') cover.style.position = 'relative';
      cover.style.zIndex = '2';
      for (let i = 0; i < 2; i++) {
        const c = cover.cloneNode(true) as HTMLElement;
        Object.assign(c.style, {
          position: 'absolute', left: `${cover.offsetLeft}px`, top: `${cover.offsetTop}px`, width: `${cover.offsetWidth}px`, height: `${cover.offsetHeight}px`,
          margin: '0', maxWidth: 'none', boxSizing: cs.boxSizing, padding: cs.padding, background: cs.backgroundColor,
          boxShadow: 'none', transition: 'none', pointerEvents: 'none', zIndex: '1', willChange: 'transform, opacity',
        });
        c.querySelectorAll<HTMLElement>('[aria-hidden]').forEach((n) => { n.style.borderRadius = radius; });
        c.setAttribute('aria-hidden', 'true');
        parent.appendChild(c);
        echoes.push(c);
      }
      undo = () => {
        echoes.forEach((c) => c.remove());
        parent.style.position = prev.pos; cover.style.position = prev.cpos; cover.style.zIndex = prev.cz;
      };
    }

    // ---- read ----
    const coverInfo = cover ? { P: centre(cover.getBoundingClientRect()), b: baseOf(cover) } : null;
    let toLocal: ((x: number, y: number) => [number, number]) | undefined;
    if (title) {
      const t = getComputedStyle(title).transform;
      if (t && t !== 'none') {
        const inv = new DOMMatrix(t).inverse();
        toLocal = (x, y) => [inv.a * x + inv.c * y, inv.b * x + inv.d * y];
      }
    }
    const letterInfo = letters.map((el) => ({ el, P: centre(el.getBoundingClientRect()) }));
    const otherInfo = others.map((el) => ({ el, P: centre(el.getBoundingClientRect()), b: baseOf(el), ctrl: !!controls && controls.contains(el) }));

    // ---- cover + echoes down the spiral ----
    if (cover && coverInfo) {
      const spin = dir * (540 + rand() * 360);
      const opts = { turns: 1.1 + rand() * 0.4, dir, spin, end: 0.04, steps: 14 };
      const ease = 'cubic-bezier(.42,0,.85,.55)';
      const a = play(l, cover, spiral(coverInfo.b, coverInfo.P, V, opts), { delay, duration: ms * 0.82, easing: ease });
      if (a) a.addEventListener('cancel', undo, { once: true });
      echoes.forEach((c, i) => {
        const lag = (i + 1) * 0.06;
        play(l, c, spiral(coverInfo.b, coverInfo.P, V, { ...opts, alpha: i === 0 ? 0.45 : 0.22 }), { delay: delay + lag * ms, duration: ms * 0.82, easing: ease });
      });
    }

    // ---- title letters spiral in after the cover ----
    const nL = letterInfo.length;
    letterInfo.forEach(({ el, P }, i) => {
      const start = 0.12 + (nL > 1 ? i / (nL - 1) : 0) * 0.3 + rand() * 0.04;
      const dur = 1 - start;
      play(l, el, spiral('', P, V, { turns: 0.6 + rand() * 0.5, dir, spin: dir * (180 + rand() * 360), end: 0.1, steps: 6, toLocal }),
        { delay: delay + start * ms, duration: dur * ms, easing: 'cubic-bezier(.45,0,.9,.5)' });
    });

    // ---- the rest gets pulled in; controls last ----
    const far = Math.hypot(ctx.view.width, ctx.view.height) / 2 || 1;
    otherInfo.forEach(({ el, P, b, ctrl }) => {
      const d = clamp01(Math.hypot(P.x - V.x, P.y - V.y) / far);
      const start = ctrl ? 0.42 + rand() * 0.14 : 0.08 + (1 - d) * 0.22 + rand() * 0.1;
      const dur = 1 - start;
      play(l, el, spiral(b, P, V, { turns: 0.45 + rand() * 0.35, dir, spin: dir * (90 + rand() * 270), end: 0.08, steps: 6 }),
        { delay: delay + start * ms, duration: dur * ms, easing: 'cubic-bezier(.45,0,.9,.5)' });
    });
    return l;
  },

  enter(ctx) {
    const l: Animation[] = [];
    const { ms, delay, rand } = ctx;
    const v = ctx.view;
    const V = vortex(ctx);
    const dir = rand() < 0.5 ? 1 : -1;
    const cover = inView(ctx, COVER, 1)[0] ?? inView(ctx, COVER_EMPTY, 1)[0] ?? null;
    const title = inView(ctx, '.drift-nowplaying h1', 1)[0] ?? null;
    const root = ctx.layer.querySelector<HTMLElement>('.drift-nowplaying');
    const controls = root && root.children.length >= 3 ? root.children[2] : null;
    const topRow = root?.firstElementChild ?? null;
    const others = outermost(inView(ctx, OTHERS, 50))
      .filter((el) => el !== cover && !el.contains(cover) && !(title && el.contains(title)) && !(cover && cover.contains(el)))
      .slice(0, 36);

    // ---- read ----
    const coverInfo = cover ? { P: centre(cover.getBoundingClientRect()), b: baseOf(cover) } : null;
    const titleB = title ? baseOf(title) : '';
    const otherInfo = others.map((el) => ({ el, r: el.getBoundingClientRect(), b: baseOf(el) }));

    if (!coverInfo && !title && !otherInfo.length) {
      play(l, ctx.layer, [{ transform: T('', 0, 0, dir * -20, 0.4), opacity: 0 }, { transform: T(''), opacity: 1 }], { delay, duration: ms, easing: EASE_BACK, fill: 'backwards' });
      return l;
    }

    // ---- the vortex spits the cover out: spiral outward, overshoot past the tilt, settle ----
    if (cover && coverInfo) {
      const { P, b } = coverInfo;
      const frames: Keyframe[] = [];
      const spinFrom = -dir * (540 + rand() * 180);
      const R = Math.hypot(P.x - V.x, P.y - V.y), a1 = Math.atan2(P.y - V.y, P.x - V.x);
      const steps = 7;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps; // 0 at the vortex … 1 at the cover's home
        const r = R * Math.pow(t, 0.8);
        const a = a1 - dir * Math.PI * 2 * (1 - t); // unwinds as it flies out
        const x = V.x + r * Math.cos(a) - P.x, y = V.y + r * Math.sin(a) - P.y;
        frames.push({ transform: T(b, x, y, spinFrom * (1 - t) + dir * 14 * t, 0.05 + 1.07 * Math.pow(t, 0.8)), offset: t * 0.6, ...(i === 0 ? { opacity: 0 } : {}) });
      }
      frames.push({ opacity: 1, offset: 0.12 });
      frames.push({ transform: T(b, 0, -6, -dir * 5, 0.96), offset: 0.8 });
      frames.push({ transform: T(b, 0, 0, 0, 1), opacity: 1, offset: 1 });
      frames.sort((a, z) => (a.offset as number) - (z.offset as number));
      play(l, cover, frames, { delay, duration: ms * 0.85, easing: 'cubic-bezier(.2,.75,.35,1)', fill: 'backwards' });
    }

    // ---- skewed title slam ----
    if (title) {
      const s = 0.26, d = Math.min(0.6, 1 - s);
      play(l, title, [
        { transform: T(titleB, -Math.min(260, v.width * 0.2), 0, 0, 1.25, -38), opacity: 0, easing: EASE_OUT },
        { opacity: 1, offset: 0.3 },
        { transform: T(titleB, 16, 0, 0, 0.97, 9), offset: 0.62, easing: 'ease-in-out' },
        { transform: T(titleB, -5, 0, 0, 1.01, -3), offset: 0.82 },
        { transform: T(titleB), opacity: 1 },
      ], { delay: delay + s * ms, duration: d * ms, easing: 'linear', fill: 'backwards' });
    }

    // ---- everything else blown in ----
    const ctrls = otherInfo.filter((o) => controls?.contains(o.el)).sort((a, z) => a.r.left - z.r.left);
    const ctrlIdx = new Map(ctrls.map((o, i) => [o.el, i]));
    let k = 0;
    for (const { el, b } of otherInfo) {
      let from: string, start: number;
      const ci = ctrlIdx.get(el);
      if (ci != null) {
        // controls rise from below, left → right, with a flick of spin
        start = 0.32 + (ctrls.length > 1 ? ci / (ctrls.length - 1) : 0) * 0.2;
        from = T(b, (rand() - 0.5) * 60, 90 + rand() * 50, (rand() - 0.5) * 120, 0.5);
      } else if (topRow?.contains(el)) {
        start = 0.12 + rand() * 0.1;
        from = T(b, 0, -70, (rand() - 0.5) * 20, 0.8);
      } else if (el.closest('[role="tablist"], [role="tabpanel"]')) {
        // tabs and lyric lines gust in from the right, staggered
        start = 0.2 + Math.min(0.3, k++ * 0.035);
        from = T(b, 160 + rand() * 140, (rand() - 0.5) * 50, dir * (8 + rand() * 18), 0.85, -18);
      } else {
        // artist / source line: slides in under the title
        start = 0.38 + rand() * 0.06;
        from = T(b, -120 - rand() * 60, 0, 0, 1, -24);
      }
      const dur = Math.min(0.55, 1 - start);
      play(l, el, [{ transform: from, opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: T(b), opacity: 1 }],
        { delay: delay + start * ms, duration: dur * ms, easing: EASE_BACK, fill: 'backwards' });
    }
    return l;
  },
};
export default effect;
