// Drift logo: the Flow wave (a wave running through a circle). Drawn on a 100×100 grid.

/** SVG inner markup for the logo in a given colour (used by the component and the browser tab icon). */
export function logoMarkup(color: string): string {
  return `<circle cx="50" cy="50" r="40" stroke="${color}" stroke-width="7" fill="none"/>`
    + `<path d="M10 50 C 22 26, 38 26, 50 50 S 78 74, 90 50" stroke="${color}" stroke-width="7" stroke-linecap="round" fill="none"/>`;
}

export function Logo({ size = 30, color = 'var(--accent)' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ flex: 'none', display: 'block' }}
      dangerouslySetInnerHTML={{ __html: logoMarkup(color) }} />
  );
}
