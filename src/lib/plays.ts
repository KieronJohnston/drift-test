// Helpers for listening history shared by saving and account sync.
import type { Play } from '../types';

/** A play is identified by when it started and which song it was. (Not by length: a play is saved as soon as
 *  it counts, then its length grows as you keep listening.) */
export const playKey = (p: Play): string => `${p.ts}|${p.trackId ?? p.master_metadata_track_name ?? ''}`;

/** Keep one copy of each play, with the longest listening time, oldest first. Plays from `primary` win ties,
 *  so an unchanged list keeps its original objects. */
export function collapsePlays(primary: Play[], extra: Play[] = []): Play[] {
  const best = new Map<string, Play>();
  for (const p of [...primary, ...extra]) {
    const k = playKey(p);
    const prev = best.get(k);
    if (!prev || p.ms_played > prev.ms_played) best.set(k, p);
  }
  return Array.from(best.values()).sort((a, b) => a.ts.localeCompare(b.ts));
}

/** True when two lists hold exactly the same play objects in the same order. */
export function samePlays(a: Play[], b: Play[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}
