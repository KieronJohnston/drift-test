// Detects "spam clicking": a navigation that lands while the previous page change is still
// running (or within a short grace window after it). Rapid navigations skip the wind effects and
// the 3D gust and just switch with a very short fade, until the user pauses.
// Classified once per history entry (location.key) so every consumer agrees.

const GRACE_MS = 150;
let lastAt = 0;
const seen = new Map<string, boolean>();

export function classifyNav(key: string, transitionMs: number): boolean {
  const hit = seen.get(key);
  if (hit !== undefined) return hit;
  const now = performance.now();
  const rapid = lastAt > 0 && now - lastAt < Math.max(250, transitionMs) + GRACE_MS;
  lastAt = now;
  seen.set(key, rapid);
  if (seen.size > 200) seen.delete(seen.keys().next().value as string);
  return rapid;
}

/** Fade length used for rapid navigations. */
export const RAPID_MS = 90;
