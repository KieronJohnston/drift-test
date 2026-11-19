// Small toolkit shared by the wind effects. Rules for every effect:
// - animate ONLY transform and opacity (WAAPI), never layout properties or filters on big areas;
// - only animate elements inside ctx.view (use `inView`) and cap the counts (letters ≤ ~90, items ≤ ~40);
// - `splitLetters` MUTATES the DOM: use it only on the EXIT layer (it is thrown away afterwards),
//   never on the live entering page (React owns that DOM);
// - entering animations must use fill 'backwards' (or 'both') so pieces are hidden until their delay.
import type { WindCtx } from './types';

export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

/** Elements matching `selector` inside the layer that intersect the visible area, in reading order, capped at `max`. */
export function inView(ctx: WindCtx, selector: string, max = 40): HTMLElement[] {
  const v = ctx.view;
  const out: { el: HTMLElement; r: DOMRect }[] = [];
  ctx.layer.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (r.bottom < v.top || r.top > v.bottom || r.right < v.left || r.left > v.right) return;
    out.push({ el, r });
  });
  out.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left));
  return out.slice(0, max).map((o) => o.el);
}

/** Drop elements that are inside another element of the list (so a card and its title don't both animate). */
export function outermost(els: HTMLElement[]): HTMLElement[] {
  return els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
}

/** EXIT ONLY. Wraps each visible character of `el` in an inline-block span and returns the spans (max `max`). */
export function splitLetters(el: HTMLElement, max = 60): HTMLElement[] {
  const spans: HTMLElement[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (spans.length >= max) break;
    const text = node.textContent ?? '';
    if (!text.trim()) continue;
    const frag = document.createDocumentFragment();
    for (const ch of text) {
      if (spans.length >= max || ch === ' ') { frag.appendChild(document.createTextNode(ch)); continue; }
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.display = 'inline-block';
      s.style.willChange = 'transform, opacity';
      frag.appendChild(s);
      spans.push(s);
    }
    node.replaceWith(frag);
  }
  return spans;
}

/** Element centre relative to the visible area, as fractions (0..1). */
export function where(ctx: WindCtx, el: HTMLElement): { x: number; y: number; r: DOMRect } {
  const r = el.getBoundingClientRect();
  const v = ctx.view;
  return { x: (r.left + r.width / 2 - v.left) / v.width, y: (r.top + r.height / 2 - v.top) / v.height, r };
}

/** Start a WAAPI animation and collect it. */
export function play(list: Animation[], el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null {
  if (typeof (el as HTMLElement).animate !== 'function') return null;
  const a = (el as HTMLElement).animate(frames, { fill: 'both', ...opts });
  list.push(a);
  return a;
}

export const EASE_OUT = 'cubic-bezier(.16,.84,.3,1)';
export const EASE_IN = 'cubic-bezier(.55,0,.85,.35)';
export const EASE_BACK = 'cubic-bezier(.22,1.4,.36,1)';
