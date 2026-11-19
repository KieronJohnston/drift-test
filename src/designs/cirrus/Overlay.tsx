// Decorative only: a few faint wind strokes that sweep across the edges of the sky.
const LINES = [
  'M -60 120 C 260 60, 520 170, 820 110 S 1300 40, 1680 120',
  'M -60 210 C 300 170, 640 260, 980 200 S 1420 150, 1680 220',
  'M -60 760 C 240 700, 560 800, 900 740 S 1360 690, 1680 770',
  'M -60 830 C 360 790, 700 870, 1040 820 S 1440 780, 1680 850',
  'M -60 480 C 420 430, 760 520, 1120 470 S 1480 430, 1680 490',
];

export function CirrusOverlay({ route }: { route: string }) {
  return (
    <svg className="cirrus-wind" data-route={route} viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden focusable="false">
      <defs>
        <linearGradient id="cirrus-wind-grad" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#cdeeff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#cdeeff" stopOpacity="1" />
          <stop offset="1" stopColor="#8fdbe3" stopOpacity="0" />
        </linearGradient>
      </defs>
      {LINES.map((d, i) => <path key={i} d={d} className={`cirrus-wind-line l${i}`} stroke="url(#cirrus-wind-grad)" />)}
    </svg>
  );
}
