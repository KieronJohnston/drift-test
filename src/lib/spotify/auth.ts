// Spotify login: Authorization Code flow with PKCE (no client secret in the browser).
// Client ID comes from .env.local → VITE_SPOTIFY_CLIENT_ID.
// Redirect URI is `${origin}/callback`; register both http://127.0.0.1:5173/callback (local; open the app at
// http://127.0.0.1:5173, Spotify does not accept "localhost") and https://drift-wind.netlify.app/callback (live) in the Spotify dashboard.
import { useEffect, useState } from 'react';

const CLIENT_ID = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim() ?? '';
const STORAGE_KEY = 'drift-spotify-auth';
const PROFILE_KEY = 'drift-spotify-profile';
const VERIFIER_KEY = 'drift-spotify-verifier';
const STATE_KEY = 'drift-spotify-state';

export const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-read-recently-played',
  'user-top-read',
];

interface StoredAuth {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  scope: string;
}

export interface SpotifyProfile {
  id: string;
  displayName: string;
  product?: string; // 'premium' | 'free' | ...
  imageUrl?: string;
}

// ---- tiny event emitter so React UI follows auth changes ----
type Listener = () => void;
const listeners = new Set<Listener>();
function emit() { listeners.forEach((l) => l()); }
export function subscribeAuth(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

function readAuth(): StoredAuth | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch { return null; }
}
function writeAuth(a: StoredAuth | null) {
  try {
    if (a) localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage unavailable */ }
  emit();
}

export function getProfile(): SpotifyProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as SpotifyProfile) : null;
  } catch { return null; }
}
export function setProfile(p: SpotifyProfile | null) {
  try {
    if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    else localStorage.removeItem(PROFILE_KEY);
  } catch { /* ignore */ }
  emit();
}

export function isConfigured(): boolean { return CLIENT_ID.length > 0; }
export function isConnected(): boolean { return !!readAuth()?.refreshToken; }
export function redirectUri(): string { return `${window.location.origin}/callback`; }

/** True when the page was opened via "localhost", which Spotify rejects as a redirect. */
export function isOnLocalhost(): boolean { return window.location.hostname === 'localhost'; }

// ---- PKCE helpers ----
function randomString(len = 64): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = '';
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}
async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  let bin = '';
  for (const b of new Uint8Array(digest)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Send the user to Spotify to approve Drift. */
export async function login(): Promise<void> {
  if (!isConfigured()) throw new Error('Spotify is not set up yet: add VITE_SPOTIFY_CLIENT_ID to .env.local and restart the dev server.');
  if (isOnLocalhost()) {
    // Spotify refuses "localhost" redirects; reopen on 127.0.0.1 so the redirect URI matches.
    window.location.href = window.location.href.replace('//localhost', '//127.0.0.1');
    return;
  }
  const verifier = randomString(64);
  const state = randomString(16);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await challengeFor(verifier),
    scope: SCOPES.join(' '),
    state,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

async function tokenRequest(body: Record<string, string>): Promise<StoredAuth> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const data = await res.json().catch(() => ({})) as {
    access_token?: string; refresh_token?: string; expires_in?: number; scope?: string;
    error?: string; error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    const why = data.error_description || data.error || `HTTP ${res.status}`;
    const err = new Error(`Spotify sign-in failed: ${why}`) as Error & { revoked?: boolean };
    // Spotify says the sign-in itself is no longer valid (not just a network or server problem).
    err.revoked = data.error === 'invalid_grant' || data.error === 'invalid_client' || res.status === 401;
    throw err;
  }
  return {
    accessToken: data.access_token,
    // Spotify may omit refresh_token on refresh; keep the old one then.
    refreshToken: data.refresh_token ?? body.refresh_token ?? '',
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? '',
  };
}

/** Finish login on /callback. Throws a readable Error on failure. */
export async function handleCallback(search: string): Promise<void> {
  const q = new URLSearchParams(search);
  const error = q.get('error');
  if (error) throw new Error(error === 'access_denied' ? 'You chose not to connect Spotify.' : `Spotify returned an error: ${error}`);
  const code = q.get('code');
  const state = q.get('state');
  const expected = sessionStorage.getItem(STATE_KEY);
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!code) throw new Error('No sign-in code came back from Spotify.');
  if (!expected || state !== expected || !verifier) {
    throw new Error('This sign-in link has expired or was opened in a different tab. Please try connecting again.');
  }
  const auth = await tokenRequest({
    client_id: CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(),
    code_verifier: verifier,
  });
  sessionStorage.removeItem(STATE_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  writeAuth(auth);
  // Fetch the profile once so the UI can show the account name.
  try {
    const res = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${auth.accessToken}` } });
    if (res.ok) {
      const me = await res.json() as { id: string; display_name?: string | null; product?: string; images?: { url: string }[] };
      setProfile({ id: me.id, displayName: me.display_name || me.id, product: me.product, imageUrl: me.images?.[0]?.url });
    }
  } catch { /* profile is optional */ }
}

let refreshing: Promise<string> | null = null;

/** A valid access token, refreshing it when it expires within 60s. Concurrent callers share one refresh. */
export async function getAccessToken(force = false): Promise<string> {
  const auth = readAuth();
  if (!auth) throw new Error('Spotify is not connected.');
  if (!force && auth.expiresAt - Date.now() > 60_000) return auth.accessToken;
  if (!refreshing) {
    refreshing = tokenRequest({ client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: auth.refreshToken })
      .then((next) => { writeAuth(next); return next.accessToken; })
      .catch((e: unknown) => {
        // Only sign out when Spotify rejected the sign-in. Being offline (fetch fails) or a Spotify outage keeps
        // you connected, and the next attempt refreshes once the network is back.
        if ((e as { revoked?: boolean })?.revoked) writeAuth(null);
        else if (e instanceof TypeError) throw new Error("Can't reach Spotify right now. Check your internet connection.");
        throw e instanceof Error ? e : new Error(String(e));
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export function logout(): void {
  writeAuth(null);
  setProfile(null);
}

export interface SpotifyAuthState {
  configured: boolean;
  connected: boolean;
  profile: SpotifyProfile | null;
}

function snapshot(): SpotifyAuthState {
  return { configured: isConfigured(), connected: isConnected(), profile: getProfile() };
}

/** React hook: re-renders when the user connects/disconnects or the profile changes. */
export function useSpotifyAuth(): SpotifyAuthState {
  const [state, setState] = useState<SpotifyAuthState>(snapshot);
  useEffect(() => {
    const update = () => setState(snapshot());
    const unsub = subscribeAuth(update);
    const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY || e.key === PROFILE_KEY) update(); };
    window.addEventListener('storage', onStorage);
    return () => { unsub(); window.removeEventListener('storage', onStorage); };
  }, []);
  return state;
}
