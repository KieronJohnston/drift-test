// Cirrus: calm frosted-glass panels floating in a drifting 3D cloudscape at twilight blue.
import './design.css';
import type { DesignModule } from '../types';
import { mountCirrusScene } from './scene';
import { CirrusOverlay } from './Overlay';

const cirrus: DesignModule = {
  mountScene: mountCirrusScene,
  Overlay: CirrusOverlay,
};

export default cirrus;
