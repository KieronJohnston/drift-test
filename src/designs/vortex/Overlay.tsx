// Decorative HUD: a rotating tick-ring "anemometer" with BPM / wind-speed readouts that follow the music.
import { useEffect, useRef } from 'react';
import { useDrift } from '../../store/useDrift';

const TICKS = Array.from({ length: 72 }, (_, i) => i);
const DIRS = ['N', 'E', 'S', 'W'];

export function VortexOverlay({ route }: { route: string }) {
  const isPlaying = useDrift((s) => s.isPlaying);
  const t = useDrift((s) => (s.currentId ? s.tracks[s.currentId] ?? null : null));
  const ringRef = useRef<SVGGElement>(null);
  const innerRef = useRef<SVGGElement>(null);
  const beatRef = useRef<SVGCircleElement>(null);
  const tempo = Math.round(t?.features?.tempo ?? 110);
  const energy = t?.features?.energy ?? 0.5;
  const wind = isPlaying ? Math.round(tempo * (0.25 + energy * 0.55)) : 3;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, angle = 0, inner = 0, last = performance.now(), speed = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const s = useDrift.getState();
      const tr = s.currentId ? s.tracks[s.currentId] : undefined;
      const bpm = tr?.features?.tempo ?? 110;
      const target = s.isPlaying ? bpm / 6 : 2;
      speed += (target * (reduced ? 0.1 : 1) - speed) * (1 - Math.exp(-dt * 2));
      angle = (angle + speed * dt) % 360;
      inner = (inner - speed * 0.6 * dt) % 360;
      ringRef.current?.setAttribute('transform', `rotate(${angle.toFixed(2)} 60 60)`);
      innerRef.current?.setAttribute('transform', `rotate(${inner.toFixed(2)} 60 60)`);
      if (beatRef.current) {
        const phase = (s.positionMs * bpm) / 60000;
        const p = s.isPlaying && !reduced ? Math.pow(1 - (phase - Math.floor(phase)), 4) : 0;
        beatRef.current.setAttribute('r', (3 + p * 4).toFixed(2));
        beatRef.current.style.opacity = String(0.35 + p * 0.65);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={`vx-hud ${route === '/now-playing' ? 'vx-hud--np' : ''}`}>
      <svg viewBox="0 0 120 120" width="112" height="112" className="vx-hud__ring">
        <circle cx="60" cy="60" r="57" className="vx-l1" />
        <g ref={ringRef}>
          {TICKS.map((i) => {
            const a = (i / TICKS.length) * Math.PI * 2;
            const long = i % 6 === 0;
            const r1 = long ? 47 : 51, r2 = 55;
            return <line key={i} x1={60 + Math.cos(a) * r1} y1={60 + Math.sin(a) * r1} x2={60 + Math.cos(a) * r2} y2={60 + Math.sin(a) * r2} className={long ? 'vx-tick-l' : 'vx-tick'} />;
          })}
          {DIRS.map((d, i) => {
            const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
            return <text key={d} x={60 + Math.cos(a) * 40} y={60 + Math.sin(a) * 40 + 3} className="vx-dir">{d}</text>;
          })}
        </g>
        <g ref={innerRef}>
          <circle cx="60" cy="60" r="31" className="vx-dash" />
          <path d="M60 26 L63 33 L57 33 Z" className="vx-arrow" />
        </g>
        <circle ref={beatRef} cx="60" cy="60" r="3" className="vx-beat" />
      </svg>
      <div className="vx-hud__read">
        <div className="vx-hud__k">BPM</div>
        <div className="vx-hud__v">{t ? tempo : '--'}</div>
        <div className="vx-hud__k">WIND</div>
        <div className="vx-hud__v">{wind}<small>km/h</small></div>
        <div className={`vx-hud__state ${isPlaying ? 'on' : ''}`}>{isPlaying ? '// LIVE' : '// CALM'}</div>
      </div>
    </div>
  );
}
