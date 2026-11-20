import { Logo } from '../components/Logo';
// Welcome flow (/welcome): three optional steps. Nothing is required to start listening.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { DesignStep, TourOffer } from '../components/DesignStep';
import { ONBOARD_DESIGN_KEY, TOUR_SEEN_KEY, hasSeen, markSeen, requestTour } from '../components/Tour';

type Step = 1 | 2 | 3;

const MOODS = ['Focus', 'Chill', 'Upbeat', 'Late night', 'Workout', 'Surprise me'];

const OPTIONS = [
  { key: 'spotify', label: 'Connect Spotify', note: 'Play songs and keep your stats up to date' },
  { key: 'history', label: 'Import your Spotify history', note: 'All-time stats from your Spotify data download' },
  { key: 'local', label: 'Add local music files', note: 'Songs on this computer, analysed for Smart Flow' },
] as const;

type OptKey = (typeof OPTIONS)[number]['key'];

const bigChoice: React.CSSProperties = {
  minHeight: 64, minWidth: 240, padding: '10px 24px', borderRadius: 999, border: '1px solid var(--border-strong)',
  background: 'transparent', color: 'var(--text)', cursor: 'pointer', display: 'inline-flex', flexDirection: 'column',
  alignItems: 'center', justifyContent: 'center', gap: 2, fontWeight: 600, fontSize: 14,
};

export default function WelcomePage() {
  const navigate = useNavigate();
  const setSettings = useDrift((s) => s.setSettings);
  const loadSample = useDrift((s) => s.loadSample);
  const [step, setStep] = useState<Step>(1);
  const [picked, setPicked] = useState<Record<OptKey, boolean>>({ spotify: false, history: false, local: false });
  const [mood, setMood] = useState<string | null>(null);

  // After the welcome choice: optional design picker, then an optional tour offer (each shown once,
  // see drift.onboardDesignSeen / drift.tourSeen), then on to Home (or Import & Connect).
  const [onboard, setOnboard] = useState<{ phase: 'design' | 'tour'; to: string } | null>(null);

  const complete = (to: string) => {
    setSettings({ hasOnboarded: true, startMood: mood && mood !== 'Surprise me' ? mood : null });
    navigate(to, { replace: true });
  };

  const finish = (to = '/') => {
    if (!hasSeen(ONBOARD_DESIGN_KEY)) setOnboard({ phase: 'design', to });
    else if (!hasSeen(TOUR_SEEN_KEY)) setOnboard({ phase: 'tour', to });
    else complete(to);
  };

  const chosenCount = Object.values(picked).filter(Boolean).length;

  const dots = (
    <div className="row" style={{ gap: 8 }} aria-label={`Step ${step} of 3`}>
      {[1, 2, 3].map((n) => (
        <span key={n} style={{ width: n === step ? 22 : 8, height: 8, borderRadius: 999, background: n === step ? 'var(--accent)' : 'var(--border-strong)', transition: 'width 160ms' }} />
      ))}
    </div>
  );

  if (onboard?.phase === 'design') {
    return <DesignStep onDone={() => {
      markSeen(ONBOARD_DESIGN_KEY);
      if (hasSeen(TOUR_SEEN_KEY)) complete(onboard.to);
      else setOnboard({ phase: 'tour', to: onboard.to });
    }} />;
  }
  if (onboard?.phase === 'tour') {
    return <TourOffer
      // The tour runs over Home; if the user is heading to Import & Connect it starts on their next visit to Home.
      onYes={() => { requestTour(); complete(onboard.to); }}
      onNo={() => { markSeen(TOUR_SEEN_KEY); complete(onboard.to); }} />;
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', padding: '32px 56px' }}>
      <div className="row" style={{ gap: 10 }}>
        <Logo size={28} />
        <span className="head" style={{ fontWeight: 700, fontSize: 16 }}>Drift</span>
      </div>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 28, alignItems: 'center', textAlign: 'center' }}>
          {step === 1 && (
            <>
              <h1 style={{ fontSize: 40 }}>Welcome to Drift</h1>
              <p className="muted" style={{ fontSize: 15, lineHeight: 1.7, margin: 0, maxWidth: 520 }}>
                Play music from Spotify, your own files and YouTube in one place. Smart Flow follows whatever you're playing, and your listening stats are here if you want them.
              </p>
              <div className="row" style={{ gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" style={bigChoice} onClick={() => finish('/')}>
                  <span>Start fresh</span>
                  <span className="muted" style={{ fontSize: 11, fontWeight: 500 }}>No accounts or imports needed</span>
                </button>
                <button type="button" style={bigChoice} onClick={() => setStep(2)}>
                  <span>Import Spotify stats</span>
                  <span className="muted" style={{ fontSize: 11, fontWeight: 500 }}>or add your own music files</span>
                </button>
              </div>
              <div className="faint" style={{ fontSize: 12 }}>You can connect accounts or import anything later in Import &amp; Connect.</div>
              <button type="button" className="link" style={{ border: 'none', background: 'transparent', cursor: 'pointer' }} onClick={() => { loadSample(); finish('/'); }}>
                Explore with sample data
              </button>
            </>
          )}

          {step === 2 && (
            <>
              {dots}
              <h1 style={{ fontSize: 30 }}>Bring in what you like</h1>
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>All optional. Tick any, or skip.</p>
              <fieldset style={{ border: 'none', padding: 0, margin: 0, width: '100%', textAlign: 'left' }}>
                <legend className="sr-only">Things to bring in</legend>
                {OPTIONS.map((o) => (
                  <label key={o.key} className="list-row" style={{ cursor: 'pointer', gap: 16 }}>
                    <input type="checkbox" checked={picked[o.key]} onChange={(e) => setPicked((p) => ({ ...p, [o.key]: e.target.checked }))} style={{ width: 20, height: 20 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{o.label}</div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{o.note}</div>
                    </div>
                  </label>
                ))}
              </fieldset>
              <div className="row" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" className="pill" onClick={() => setStep(1)}>Back</button>
                <button type="button" className="pill" onClick={() => finish('/')}>Skip for now</button>
                <button type="button" className="pill primary" onClick={() => {
                  if (picked.history || picked.local || picked.spotify) finish('/import');
                  else setStep(3);
                }}>
                  {chosenCount ? `Continue with ${chosenCount}` : 'Continue'}
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              {dots}
              <h1 style={{ fontSize: 30 }}>Pick a vibe to start</h1>
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>Smart Flow uses it as a starting point, even with no history.</p>
              <div className="tabs" role="group" aria-label="Moods" style={{ justifyContent: 'center' }}>
                {MOODS.map((m) => (
                  <button key={m} type="button" className={`pill ${mood === m ? 'active' : ''}`} aria-pressed={mood === m} onClick={() => setMood(m)}>{m}</button>
                ))}
              </div>
              <div className="row" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" className="pill" onClick={() => setStep(2)}>Back</button>
                <button type="button" className="pill primary" onClick={() => finish('/')}>{mood ? `Start listening: ${mood}` : 'Start listening'}</button>
              </div>
              <button type="button" className="link" style={{ border: 'none', background: 'transparent', cursor: 'pointer' }} onClick={() => finish('/')}>Skip</button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
