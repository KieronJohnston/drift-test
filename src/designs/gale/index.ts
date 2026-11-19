// Gale: Persona 3 Reload-style slanted menus slicing through rushing wind streams.
import './design.css';
import type { DesignModule } from '../types';
import { mountGaleScene } from './scene';
import GaleOverlay from './Overlay';

const mod: DesignModule = { mountScene: mountGaleScene, Overlay: GaleOverlay };
export default mod;
