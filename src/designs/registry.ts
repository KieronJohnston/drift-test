import type { DesignInfo } from './types';

const gale = () => import('./gale');
/** Range for Gale's page-transition speed setting (ms). */
export const GALE_SPEED = { min: 400, max: 1400, step: 50, default: 700 };
export const DESIGNS: DesignInfo[] = [
  { id: 'classic', theme: 'classic', name: 'Classic', tagline: 'The original flat Drift UI (accent colours apply)', transitionMs: 0 },
  { id: 'gale', theme: 'gale', name: 'Gale', tagline: 'Persona-style slanted menus in rushing wind; every page gets blown away its own way', transitionMs: 700, load: gale },
  { id: 'cirrus', theme: 'cirrus', name: 'Cirrus', tagline: 'Calm glass panels floating in a drifting 3D cloudscape', transitionMs: 450, load: () => import('./cirrus') },
  { id: 'vortex', theme: 'vortex', name: 'Vortex', tagline: 'A music-reactive whirlwind of particles orbiting the song', transitionMs: 450, load: () => import('./vortex') },
];
export const designById = (id: string) => DESIGNS.find((d) => d.id === id) ?? DESIGNS[1];
