// /callback: Spotify sends the user back here after they approve Drift.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { handleCallback } from '../lib/spotify/auth';

export default function SpotifyCallbackPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false); // StrictMode runs effects twice in dev; the code can only be exchanged once.

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    handleCallback(location.search)
      .then(() => navigate('/import?spotify=connected', { replace: true }))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [location.search, navigate]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <div role="status" aria-live="polite" style={{ maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'flex-start' }}>
        <div aria-hidden style={{ width: 36, height: 36, borderRadius: 999, border: '2px solid var(--accent)' }} />
        {error ? (
          <>
            <h1 style={{ fontSize: 22 }}>Couldn't connect Spotify</h1>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>{error}</p>
            <Link to="/import" className="pill primary">Back to Import &amp; Connect</Link>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 22 }}>Connecting Spotify…</h1>
            <p className="muted" style={{ margin: 0 }}>This only takes a moment.</p>
          </>
        )}
      </div>
    </div>
  );
}
