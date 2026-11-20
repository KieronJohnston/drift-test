// First-run onboarding, shown by the Welcome page right after the welcome choice:
//   DesignStep — pick a background design; selecting a card applies it live (the real 3D scene behind
//                this translucent page changes), each card also has a cheap CSS-animated thumbnail.
//   TourOffer  — "Take a quick tour?" (the tour itself runs over the real app, see Tour.tsx).
import { useRef, useState } from 'react';
import { Logo } from './Logo';
import { DESIGNS } from '../designs/registry';
import { useDesign } from '../designs/DesignHost';
import './onboarding.css';

const THUMB_THEMES = new Set(['classic', 'gale', 'cirrus', 'vortex']);
const thumbClass = (id: string, theme: string) =>
  id === 'gale-flow' ? 'gale-flow' : THUMB_THEMES.has(theme) ? theme : 'generic';

function Thumb({ id, theme }: { id: string; theme: string }) {
  return (
    <div className={`onb-thumb onb-thumb--${thumbClass(id, theme)}`} aria-hidden>
      <i /><i /><i /><i /><i />
    </div>
  );
}

function Header() {
  return (
    <div className="row" style={{ gap: 10 }}>
      <Logo size={28} />
      <span className="head" style={{ fontWeight: 700, fontSize: 16 }}>Drift</span>
    </div>
  );
}

export function DesignStep({ onDone }: { onDone: () => void }) {
  const current = useDesign((d) => d.id);
  const quality = useDesign((d) => d.quality);
  // Skip keeps whatever design was active when the step opened.
  const initial = useRef(current);
  const [focusIdx, setFocusIdx] = useState(() => Math.max(0, DESIGNS.findIndex((d) => d.id === current)));
  const cards = useRef<(HTMLButtonElement | null)[]>([]);

  const pick = (i: number, focus = false) => {
    const d = DESIGNS[i];
    if (!d) return;
    setFocusIdx(i);
    if (useDesign.getState().id !== d.id) useDesign.getState().set(d.id);
    if (focus) cards.current[i]?.focus();
  };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = DESIGNS.length;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next >= 0) { e.preventDefault(); pick(next, true); }
  };

  const skip = () => {
    if (useDesign.getState().id !== initial.current) useDesign.getState().set(initial.current);
    onDone();
  };

  return (
    <div className="onb-page">
      <Header />
      <main className="onb-main">
        <div className="row" style={{ gap: 8 }} aria-hidden>
          <span style={{ width: 22, height: 8, borderRadius: 999, background: 'var(--accent)' }} />
          <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--border-strong)' }} />
        </div>
        <h1 id="onb-design-title" style={{ fontSize: 34, margin: 0 }}>Pick your background</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.6, maxWidth: 560 }}>
          Choose one to see it live behind this screen. You can change it any time in Settings › Appearance.
        </p>
        <div className="onb-grid" role="radiogroup" aria-labelledby="onb-design-title">
          {DESIGNS.map((d, i) => {
            const on = d.id === current;
            return (
              <button key={d.id} ref={(el) => { cards.current[i] = el; }} type="button" role="radio" aria-checked={on}
                tabIndex={i === focusIdx ? 0 : -1} className="onb-card"
                onClick={() => pick(i)} onKeyDown={(e) => onKey(e, i)} onFocus={() => setFocusIdx(i)}>
                <Thumb id={d.id} theme={d.theme} />
                <span className="onb-card-name">
                  <span className="truncate">{d.name}</span>
                  <span className="onb-check" aria-hidden>✓</span>
                </span>
                <span className="onb-card-tag">{d.tagline}</span>
              </button>
            );
          })}
        </div>
        {quality === 'off' && (
          <div className="faint" style={{ fontSize: 12 }}>Wind effects are turned off, so the live background is paused. Turn them on in Settings › Appearance.</div>
        )}
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="pill" onClick={skip}>Skip</button>
          <button type="button" className="pill primary" onClick={onDone}>Continue</button>
        </div>
      </main>
    </div>
  );
}

export function TourOffer({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <div className="onb-page">
      <Header />
      <main className="onb-main">
        <section className="onb-offer" aria-labelledby="onb-tour-title">
          <div className="row" style={{ gap: 8 }} aria-hidden>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--border-strong)' }} />
            <span style={{ width: 22, height: 8, borderRadius: 999, background: 'var(--accent)' }} />
          </div>
          <h1 id="onb-tour-title" style={{ fontSize: 30, margin: 0 }}>Take a quick tour?</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
            A few pointers around Drift: where things are, Smart Flow, lyrics and your stats. Takes under a minute, and you can skip any time.
          </p>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="pill" onClick={onNo}>Skip</button>
            <button type="button" className="pill primary" onClick={onYes} autoFocus>Show me around</button>
          </div>
          <div className="faint" style={{ fontSize: 12 }}>You can replay it later from Settings › Appearance.</div>
        </section>
      </main>
    </div>
  );
}
