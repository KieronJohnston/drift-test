// Vortex: a music-reactive whirlwind of particles orbiting the song, with angular HUD styling.
import './design.css';
import type { DesignModule } from '../types';
import { mountVortex } from './scene';
import { VortexOverlay } from './Overlay';

const mod: DesignModule = { mountScene: mountVortex, Overlay: VortexOverlay };
export default mod;
