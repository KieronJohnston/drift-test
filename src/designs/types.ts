// Shared contract for Drift-wind design concepts. Each concept lives in src/designs/<id>/
// and default-exports a DesignModule from its index.ts (which also imports its own design.css).
import type { ComponentType } from 'react';

/** Live values a 3D scene can read every frame (call getSignals() inside your render loop). */
export interface SceneSignals {
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  /** 0..1, defaults to 0.5 when the track has no audio features */
  energy: number;
  /** BPM, defaults to 110 */
  tempo: number;
  /** 0..1 mood, defaults to 0.5 */
  valence: number;
  /** 0..1 */
  volume: number;
  /** Current route path, e.g. "/", "/stats", "/now-playing" */
  route: string;
  trackId: string | null;
  title: string | null;
  artist: string | null;
  /** Album art URL when available */
  coverUrl: string | null;
  /** 0..360, a per-track hue Drift already uses for placeholder covers */
  hue: number;
  /** Pointer position in -1..1 (x right, y up) for parallax */
  pointerX: number;
  pointerY: number;
  /** Wind quality chosen in Settings. 'off' never reaches a scene (the canvas isn't mounted). */
  quality: WindQuality;
  /** Page-transition length for the active design variant, in ms (e.g. 450 or 800). */
  transitionMs: number;
  /** performance.now() when the route last changed (0 before the first change). */
  routeChangedAt: number;
  /** The route before the last change. */
  prevRoute: string;
  /** True when the last route change was a rapid (spam-click) navigation: skip the gust, morph quickly. */
  routeRapid: boolean;
}

export type WindQuality = 'off' | 'low' | 'medium' | 'high';

export interface DesignModule {
  /** Start a WebGL scene on the full-screen canvas. Return a cleanup that stops the loop and disposes everything. */
  mountScene(canvas: HTMLCanvasElement, getSignals: () => SceneSignals): () => void;
  /** Optional extra decorative DOM rendered above the app (fixed, full screen, pointer-events: none by default). */
  Overlay?: ComponentType<{ route: string }>;
}

export interface DesignInfo {
  /** Key saved in settings (several variants can share one theme). */
  id: string;
  /** Value of <html data-design>; CSS and the scene module are per theme. */
  theme: string;
  name: string;
  tagline: string;
  /** Page-transition length in ms for this variant. */
  transitionMs: number;
  load?: () => Promise<{ default: DesignModule }>;
}
