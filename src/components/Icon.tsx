// Stroke icon set (24px grid). Decorative by default; pass `label` to expose to screen readers.
const PATHS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5|M5 9.5V21h14V9.5',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14|m20 20-3.5-3.5',
  library: 'M4 4v16|M9 4v16|m14 4 6 16',
  stats: 'M5 20V11|M12 20V4|M19 20v-6',
  similar: 'M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0',
  import: 'M12 3v12|m7 10 5 5 5-5|M4 21h16',
  settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6|M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  sidebar: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|M9 4v16',
  panel: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|M15 4v16',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7z|M13 4h4v16h-4z',
  next: 'M5 4l10 8-10 8z|M19 5v14',
  prev: 'M19 4L9 12l10 8z|M5 5v14',
  shuffle: 'M16 3h5v5|M4 20 21 3|M21 16v5h-5|M15 15l6 6|M4 4l5 5',
  repeat: 'M17 1l4 4-4 4|M3 11V9a4 4 0 0 1 4-4h14|M7 23l-4-4 4-4|M21 13v2a4 4 0 0 1-4 4H3',
  volume: 'M11 5 6 9H2v6h4l5 4V5z|M15.5 8.5a5 5 0 0 1 0 7',
  expand: 'M15 3h6v6|M9 21H3v-6|M21 3l-7 7|M3 21l7-7',
  shrink: 'M4 14h6v6|M20 10h-6V4|M14 10l7-7|M3 21l7-7',
  close: 'M6 6l12 12|M18 6 6 18',
  plus: 'M12 5v14|M5 12h14',
  check: 'M5 12l5 5L20 7',
  pin: 'M12 17v5|M9 3h6l-1 6 3 4H7l3-4z',
  edit: 'M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  drag: 'M9 6h.01|M15 6h.01|M9 12h.01|M15 12h.01|M9 18h.01|M15 18h.01',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8|M21 3v5h-5',
  music: 'M9 18V5l12-2v13|M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0|M21 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  upload: 'M12 16V4|m6 10 6-6 6 6|M4 20h16',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8|M4 21a8 8 0 0 1 16 0',
  'chevron-left': 'm15 18-6-6 6-6',
  'chevron-right': 'm9 18 6-6-6-6',
};

export function Icon({ name, size = 18, label, className }: { name: keyof typeof PATHS | string; size?: number; label?: string; className?: string }) {
  const d = PATHS[name] ?? '';
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className={className}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ flex: 'none' }}
    >
      {d.split('|').map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}
