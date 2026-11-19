// Contract for Gale's per-page "wind blows the page away" transitions.
// Each page has a WindEffect with an exit (the leaving page's pieces get blown away) and an
// enter (the new page's pieces get blown in). PageTransition picks exit by the OLD route and
// enter by the NEW route, and runs both with the Web Animations API.

export interface WindCtx {
  /** The page layer to animate (exit: the inert leaving copy; enter: the live new page). */
  layer: HTMLElement;
  /** Start offset for this phase in ms (pass as `delay` to your animations). */
  delay: number;
  /** Length of this phase in ms. All animations must finish by delay + ms. */
  ms: number;
  /** Full transition length chosen in Settings (exit + enter overlap inside it). */
  total: number;
  /** Visible page area in viewport coordinates (the scroll container's rect). Use it to skip off-screen elements. */
  view: DOMRect;
  fromRoute: string;
  toRoute: string;
  /** Deterministic random in [0,1) for this transition. */
  rand: () => number;
}

/** Return every Animation you start, so the engine can cancel them if the user navigates again mid-way. */
export type WindPhase = (ctx: WindCtx) => Animation[];

export interface WindEffect {
  exit: WindPhase;
  enter: WindPhase;
}
