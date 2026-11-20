import type { DesignInfo } from './types';

const gale = () => import('./gale');
/** Range for Gale's page-transition speed setting (ms). */
export const GALE_SPEED = { min: 400, max: 1400, step: 50, default: 1000 };
export const DESIGNS: DesignInfo[] = [
  { id: 'classic', theme: 'classic', name: 'Classic', tagline: 'The original flat Drift UI (accent colours apply)', transitionMs: 0 },
  { id: 'gale', theme: 'gale', name: 'Gale', tagline: 'Bold slanted menus in rushing straight wind streaks; every page gets blown away its own way', transitionMs: 1000, load: gale },
  { id: 'gale-flow', theme: 'gale', name: 'Gale · Flow', tagline: 'Gale with swirling, curling wind lines, like wind drawn in a sketchbook', transitionMs: 1000, load: () => import('./gale/flow') },
  { id: 'cirrus', theme: 'cirrus', name: 'Cirrus', tagline: 'Calm glass panels floating in a drifting 3D cloudscape', transitionMs: 450, load: () => import('./cirrus') },
  { id: 'vortex', theme: 'vortex', name: 'Vortex', tagline: 'A music-reactive whirlwind of particles orbiting the song', transitionMs: 450, load: () => import('./vortex') },
];
export const designById = (id: string) => DESIGNS.find((d) => d.id === id) ?? DESIGNS[1];
