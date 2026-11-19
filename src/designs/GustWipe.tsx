// Gale's page-change band: a slanted gust of white/teal slabs and wind streaks that sweeps the
// page area left -> right (up-right streaks, -10deg slant) in exactly `ms`, flinging a few paper
// scraps. ~15 plain DOM nodes; the sweep is one WAAPI transform, the details are CSS animations
// timed off --gw-ms. Mounted only for the duration of a transition (remount = restart).
import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

const STREAKS: Array<[top: number, left: number, width: number, h: number, delay: number, teal?: boolean]> = [
  [8, 62, 120, 2, 0.00],
  [19, 74, 90, 3, 0.06, true],
  [31, 58, 140, 2, 0.02],
  [46, 80, 70, 4, 0.10],
  [58, 66, 110, 2, 0.04, true],
  [71, 72, 95, 3, 0.08],
  [86, 60, 130, 2, 0.03, true],
];
const SCRAPS: Array<[top: number, left: number, size: number, dx: number, dy: number, rot: number, teal?: boolean]> = [
  [22, 90, 16, 260, -150, 420],
  [44, 84, 11, 340, -90, -300, true],
  [63, 92, 14, 220, -170, 540],
  [80, 86, 9, 300, -120, -380, true],
];

export function GustWipe({ ms }: { ms: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const band = bandRef.current;
    const main = root?.closest<HTMLElement>('.drift-main');
    if (!root || !band) return;
    const w = main?.clientWidth || root.parentElement?.clientWidth || window.innerWidth;
    const h = main?.clientHeight || window.innerHeight;
    root.style.height = `${h}px`;
    const bw = Math.round(Math.min(Math.max(w * 0.5, 300), 720));
    band.style.width = `${bw}px`;
    const slack = h * 0.25 + 40; // the -10deg skew leans the band ~0.18h past its box at top/bottom
    if (typeof band.animate !== 'function') return;
    const a = band.animate([
      { transform: `translate3d(${-bw - slack}px,0,0) skewX(-10deg)` },
      { transform: `translate3d(${w + slack}px,0,0) skewX(-10deg)` },
    ], { duration: ms, easing: 'cubic-bezier(.62,.02,.32,1)', fill: 'both' });
    return () => a.cancel();
  }, [ms]);

  return (
    <div ref={rootRef} className="gw-root" aria-hidden style={{ '--gw-ms': `${ms}ms` } as CSSProperties}>
      <div ref={bandRef} className="gw-band">
        <div className="gw-trail" />
        <div className="gw-core" />
        <div className="gw-teal" />
        <div className="gw-white" />
        {STREAKS.map(([top, left, width, hgt, delay, teal], i) => (
          <i key={`s${i}`} className={teal ? 'gw-streak teal' : 'gw-streak'}
            style={{ top: `${top}%`, left: `${left}%`, width: `${width}%`, height: hgt, '--gw-d': delay } as CSSProperties} />
        ))}
        {SCRAPS.map(([top, left, size, dx, dy, rot, teal], i) => (
          <i key={`p${i}`} className={teal ? 'gw-scrap teal' : 'gw-scrap'}
            style={{ top: `${top}%`, left: `${left}%`, width: size, height: size * 0.7, '--gw-dx': `${dx}px`, '--gw-dy': `${dy}px`, '--gw-r': `${rot}deg` } as CSSProperties} />
        ))}
      </div>
    </div>
  );
}
