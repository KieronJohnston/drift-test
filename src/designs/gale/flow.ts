// Gale · Flow: the Gale look with wavy, curling wind lines instead of straight streaks.
import './design.css';
import type { DesignModule } from '../types';
import { mountGaleFlowScene } from './scene-flow';
import GaleOverlay from './Overlay';

const mod: DesignModule = { mountScene: mountGaleFlowScene, Overlay: GaleOverlay };
export default mod;
