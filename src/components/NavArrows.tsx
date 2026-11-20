// Spotify-style back / forward arrows pinned to the top of the app frame's scroll area.
// Lives above <PageTransition /> so it never animates away with the page.
//
// react-router v7's BrowserRouter stores a numeric `idx` in history.state (0 = first entry of this
// tab's in-app history). Back is disabled at idx 0, except on Artist/Album pages opened directly,
// where it falls back to /search so a profile is never a dead end. Forward is enabled while the
// current idx is below the newest idx seen: a PUSH truncates the forward stack (newest = idx), a
// POP only raises it. The newest idx is kept in sessionStorage so a reload keeps Forward right.
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Icon } from './Icon';
import '../designs/gale/nav-arrows.css';

const KEY = 'drift.nav.maxIdx';
let maxIdx = (() => {
  try { return Number(sessionStorage.getItem(KEY)) || 0; } catch { return 0; }
})();
let lastKey = '';

const currentIdx = (): number => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : 0;
};

function track(key: string, type: string): number {
  const idx = currentIdx();
  if (key !== lastKey) {
    lastKey = key;
    maxIdx = type === 'PUSH' ? idx : Math.max(maxIdx, idx);
    try { sessionStorage.setItem(KEY, String(maxIdx)); } catch { /* storage unavailable */ }
  }
  return idx;
}

export function NavArrows() {
  const loc = useLocation();
  const navType = useNavigationType();
  const navigate = useNavigate();
  const idx = track(loc.key, navType);

  const isProfile = /^\/(artist|album)(\/|$)/.test(loc.pathname);
  const canBack = idx > 0;
  const backToSearch = !canBack && isProfile;
  const canForward = idx < maxIdx;

  const back = () => {
    if (canBack) navigate(-1);
    else if (backToSearch) navigate('/search');
  };

  return (
    <nav className="drift-navbar" aria-label="History">
      <button type="button" className="icon-btn outline nav-arrow" onClick={back}
        disabled={!canBack && !backToSearch} aria-label="Go back" title={backToSearch ? 'Back to search' : 'Go back'}>
        <Icon name="chevron-left" size={20} />
      </button>
      <button type="button" className="icon-btn outline nav-arrow" onClick={() => navigate(1)}
        disabled={!canForward} aria-label="Go forward" title="Go forward">
        <Icon name="chevron-right" size={20} />
      </button>
    </nav>
  );
}
