// Mounts the active design: sets <html data-design / data-route>, runs its 3D scene on a
// fixed canvas behind the app and renders its optional Overlay. The design and wind quality
// are chosen in Settings > Appearance (useDesign store, saved in localStorage).
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { create } from 'zustand';
import { DESIGNS, designById, GALE_SPEED } from './registry';
import type { DesignModule, SceneSignals, WindQuality } from './types';
import { useDrift } from '../store/useDrift';
import { trackArt } from '../components/ui';
import { classifyNav } from './rapidNav';

const KEY = 'drift.design';
const QKEY = 'drift.windQuality';
const read = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const SKEY = 'drift.galeSpeed';
const storedId = read(KEY, '');
const savedId = storedId || 'gale';
// Older builds had two Gale entries (450ms / 800ms); fold them into one Gale + a speed setting.
const legacySpeed = savedId === 'gale-800' ? 800 : storedId === 'gale' && !read(SKEY, '') ? 450 : 0;
const initialId = savedId === 'gale-800' ? 'gale' : savedId;
const initialQ = read(QKEY, 'high') as WindQuality;
const clampSpeed = (n: number) => Math.min(GALE_SPEED.max, Math.max(GALE_SPEED.min, Math.round(n) || GALE_SPEED.default));
// One-time bump: speeds saved below the new 1000ms default (from early testing) move up to 1000ms.
const SPEED_V = 'drift.galeSpeedV2';
let savedSpeed = Number(read(SKEY, '')) || legacySpeed || GALE_SPEED.default;
if (!read(SPEED_V, '')) { if (savedSpeed < GALE_SPEED.default) { savedSpeed = GALE_SPEED.default; write(SKEY, String(savedSpeed)); } write(SPEED_V, '1'); }
const initialSpeed = clampSpeed(savedSpeed);

export const useDesign = create<{ id: string; quality: WindQuality; speedMs: number; set: (id: string) => void; setQuality: (q: WindQuality) => void; setSpeed: (ms: number) => void }>((set) => ({
  id: DESIGNS.some((d) => d.id === initialId) ? initialId : 'gale',
  quality: (['off', 'low', 'medium', 'high'] as const).includes(initialQ) ? initialQ : 'high',
  set: (id) => { write(KEY, id); set({ id }); },
  setQuality: (quality) => { write(QKEY, quality); set({ quality }); },
  speedMs: initialSpeed,
  setSpeed: (ms) => { const v = clampSpeed(ms); write(SKEY, String(v)); set({ speedMs: v }); },
}));
/** Transition length for a design given the saved Gale speed. */
const msFor = (id: string, speedMs: number) => { const d = designById(id); return d.theme === 'gale' ? speedMs : d.transitionMs; };
/** The active design entry, with transitionMs reflecting the user's speed setting for Gale. */
export const useActiveDesign = () => {
  const id = useDesign((d) => d.id);
  const speed = useDesign((d) => d.speedMs);
  const d = designById(id);
  return d.theme === 'gale' ? { ...d, transitionMs: speed } : d;
};

const pointer = { x: 0, y: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
  }, { passive: true });
}
const routeInfo = { route: typeof window !== 'undefined' ? window.location.pathname : '/', prev: '/', at: 0, rapid: false };

function readSignals(): SceneSignals {
  const s = useDrift.getState();
  const d = useDesign.getState();
  const t = s.currentId ? s.tracks[s.currentId] ?? null : null;
  const f = t?.features;
  return {
    isPlaying: s.isPlaying,
    positionMs: s.positionMs,
    durationMs: t?.durationMs ?? 0,
    energy: f?.energy ?? 0.5,
    tempo: f?.tempo ?? 110,
    valence: f?.valence ?? 0.5,
    volume: s.volume,
    route: routeInfo.route,
    trackId: t?.id ?? null,
    title: t?.title ?? null,
    artist: t?.artist ?? null,
    coverUrl: t ? trackArt(t, true) ?? null : null,
    hue: t?.hue ?? 205,
    pointerX: pointer.x,
    pointerY: pointer.y,
    quality: d.quality,
    transitionMs: msFor(d.id, d.speedMs),
    routeChangedAt: routeInfo.at,
    prevRoute: routeInfo.prev,
    routeRapid: routeInfo.rapid,
  };
}

export function DesignHost() {
  const design = useActiveDesign();
  const quality = useDesign((d) => d.quality);
  const theme = design.theme;
  const designId = design.id;
  const loc = useLocation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mod, setMod] = useState<{ id: string; m: DesignModule } | null>(null);

  useEffect(() => {
    const el = document.documentElement;
    el.dataset.design = theme;
    el.style.setProperty('--page-transition-ms', `${design.transitionMs}ms`);
  }, [theme, design.transitionMs]);
  useEffect(() => {
    if (loc.pathname !== routeInfo.route) {
      routeInfo.rapid = classifyNav(loc.key, design.transitionMs);
      routeInfo.prev = routeInfo.route;
      routeInfo.route = loc.pathname;
      routeInfo.at = performance.now();
    }
    document.documentElement.dataset.route = loc.pathname;
  }, [loc.pathname]);

  useEffect(() => {
    let alive = true;
    const info = DESIGNS.find((d) => d.id === designId);
    if (!info?.load) { setMod(null); return; }
    info.load().then((m) => { if (alive) setMod({ id: designId, m: m.default }); }).catch((e) => console.error('Design failed to load', e));
    return () => { alive = false; };
  }, [designId]);

  const sceneOn = quality !== 'off' && theme !== 'classic' && mod?.id === designId;
  useEffect(() => {
    if (!sceneOn || !mod || !canvasRef.current) return;
    try { return mod.m.mountScene(canvasRef.current, readSignals); }
    catch (e) { console.error('Scene failed', e); }
  }, [sceneOn, mod]);

  const Overlay = mod?.id === designId ? mod.m.Overlay : undefined;
  return (
    <>
      {sceneOn && <canvas key={designId} ref={canvasRef} className="design-canvas" aria-hidden />}
      {Overlay && <div className="design-overlay" aria-hidden><Overlay route={loc.pathname} /></div>}
    </>
  );
}
