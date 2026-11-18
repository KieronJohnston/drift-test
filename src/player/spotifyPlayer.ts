// Spotify Web Playback SDK: turns this browser tab into a Spotify device called "Drift".
// Requires Spotify Premium and the `streaming` scope.
import { getAccessToken } from '../lib/spotify/auth';

// ---- minimal SDK typings ----
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (opts: SpotifyPlayerOptions) => SpotifySdkPlayer };
  }
}
interface SpotifyPlayerOptions {
  name: string;
  getOAuthToken: (cb: (token: string) => void) => void;
  volume?: number;
}
interface SdkTrack { uri: string; id: string | null; name: string; duration_ms: number; linked_from?: { uri: string | null; id: string | null } | null }

// Spotify sometimes swaps in another copy of a song for your country ("relinking"): the player then reports a
// different URI, with the one we asked for in linked_from. Treat both as the same song.
const isLoaded = (t: SdkTrack | null | undefined): boolean => !!t && !!loadedUri && (t.uri === loadedUri || t.linked_from?.uri === loadedUri);
interface SdkState {
  paused: boolean;
  position: number;
  duration: number;
  track_window: { current_track: SdkTrack | null; previous_tracks: SdkTrack[]; next_tracks: SdkTrack[] };
}
type SdkError = { message: string };
interface SpotifySdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: 'ready' | 'not_ready', cb: (d: { device_id: string }) => void): boolean;
  addListener(event: 'player_state_changed', cb: (s: SdkState | null) => void): boolean;
  addListener(event: 'initialization_error' | 'authentication_error' | 'account_error' | 'playback_error' | 'autoplay_failed', cb: (e: SdkError) => void): boolean;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(ms: number): Promise<void>;
  setVolume(v: number): Promise<void>;
  getCurrentState(): Promise<SdkState | null>;
  activateElement?(): Promise<void>;
}

export interface SpotifyPlaybackState {
  positionMs: number;
  durationMs: number;
  paused: boolean;
  uri: string | null;
  /** True once when the loaded song finishes. */
  ended: boolean;
}

export type SpotifyPlayerErrorKind = 'account' | 'authentication' | 'initialization' | 'playback' | 'autoplay' | 'api';
export interface SpotifyPlayerError { kind: SpotifyPlayerErrorKind; message: string }

let player: SpotifySdkPlayer | null = null;
let deviceId: string | null = null;
let readyPromise: Promise<string> | null = null;
// Output gain (already passed through perceptualGain by the engine). Default = slider at 70%.
let currentVolume = 0.0631;
let loadedUri: string | null = null;
let hasStartedLoaded = false;
let endedFired = false;
let pollTimer: number | null = null;
let lastState: SpotifyPlaybackState | null = null;

export let lastError: SpotifyPlayerError | null = null;

/** Human-readable player status for the diagnostics row on Import & Connect. */
export type PlayerStatus = 'idle' | 'loading-script' | 'connecting' | 'ready' | 'error';
let status: PlayerStatus = 'idle';
const statusListeners = new Set<(s: PlayerStatus) => void>();
function setStatus(s: PlayerStatus) { status = s; statusListeners.forEach((l) => l(s)); }
export function getStatus(): PlayerStatus { return status; }
export function onStatus(cb: (s: PlayerStatus) => void): () => void { statusListeners.add(cb); return () => { statusListeners.delete(cb); }; }
let transferredTo: string | null = null;

const stateListeners = new Set<(s: SpotifyPlaybackState) => void>();
const errorListeners = new Set<(e: SpotifyPlayerError) => void>();

function setError(kind: SpotifyPlayerErrorKind, message: string) {
  const friendly: Record<SpotifyPlayerErrorKind, string> = {
    account: 'Spotify playback needs a Premium account.',
    authentication: 'Spotify sign-in expired. Please connect again.',
    initialization: 'This browser could not start Spotify playback (try Chrome, Edge or Firefox, and allow protected content/DRM).',
    playback: 'Spotify could not play this song.',
    autoplay: 'The browser blocked autoplay. Press play to start.',
    api: message,
  };
  lastError = { kind, message: kind === 'api' ? message : `${friendly[kind]}${message ? ` (${message})` : ''}` };
  errorListeners.forEach((l) => l(lastError!));
}

export function onError(cb: (e: SpotifyPlayerError) => void): () => void {
  errorListeners.add(cb);
  return () => { errorListeners.delete(cb); };
}

export function onState(cb: (s: SpotifyPlaybackState) => void): () => void {
  stateListeners.add(cb);
  if (lastState) cb(lastState);
  return () => { stateListeners.delete(cb); };
}

function emitState(s: SpotifyPlaybackState) {
  lastState = s;
  stateListeners.forEach((l) => l(s));
}

function loadSdkScript(): Promise<void> {
  if (window.Spotify?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const prev = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => { prev?.(); resolve(); };
    if (!document.querySelector('script[data-spotify-sdk]')) {
      const s = document.createElement('script');
      s.src = 'https://sdk.scdn.co/spotify-player.js';
      s.async = true;
      s.dataset.spotifySdk = 'true';
      s.onerror = () => reject(new Error('Could not load the Spotify player script (blocked by the network or an ad blocker?).'));
      document.head.appendChild(s);
    }
  });
}

function handleSdkState(s: SdkState | null) {
  if (!s) return;
  const cur = s.track_window.current_track;
  // Report the URI Drift asked for when Spotify relinked it, so the rest of the app recognises the song.
  const uri = isLoaded(cur) ? loadedUri : cur?.uri ?? null;
  let ended = false;
  if (loadedUri && uri === loadedUri) {
    if (s.position > 0 || !s.paused) hasStartedLoaded = true;
    // Song finished: Spotify resets to position 0 and pauses, or the previous_tracks list now contains it.
    const inPrevious = s.track_window.previous_tracks.some((t) => isLoaded(t));
    if (hasStartedLoaded && !endedFired && s.paused && (s.position === 0 || inPrevious)) ended = true;
  } else if (loadedUri && hasStartedLoaded && uri !== loadedUri && !endedFired) {
    // Spotify moved on to something else on its own (autoplay): treat our song as finished.
    ended = true;
  }
  if (ended) endedFired = true;
  emitState({ positionMs: s.position, durationMs: s.duration, paused: s.paused, uri, ended });
}

function startPolling() {
  if (pollTimer != null) return;
  // The SDK only reports on changes; poll so the progress bar moves smoothly.
  pollTimer = window.setInterval(async () => {
    if (!player || !lastState || lastState.paused) return;
    const s = await player.getCurrentState().catch(() => null);
    if (s) handleSdkState(s);
  }, 500);
}

/** Load the SDK, connect, and resolve with this tab's Spotify device id. */
export function ensureReady(): Promise<string> {
  if (deviceId) return Promise.resolve(deviceId);
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    setStatus('loading-script');
    await loadSdkScript();
    setStatus('connecting');
    const Player = window.Spotify?.Player;
    if (!Player) throw new Error('Spotify player failed to load.');
    player = new Player({
      name: 'Drift',
      getOAuthToken: (cb) => { getAccessToken().then(cb).catch(() => setError('authentication', '')); },
      volume: currentVolume,
    });
    const p = player;
    const id = await new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Spotify player took too long to start.')), 15000);
      p.addListener('ready', ({ device_id }) => { window.clearTimeout(timeout); deviceId = device_id; resolve(device_id); });
      p.addListener('not_ready', () => { deviceId = null; });
      p.addListener('initialization_error', (e) => { window.clearTimeout(timeout); setError('initialization', e.message); reject(new Error(e.message)); });
      p.addListener('authentication_error', (e) => { window.clearTimeout(timeout); setError('authentication', e.message); reject(new Error(e.message)); });
      p.addListener('account_error', (e) => { window.clearTimeout(timeout); setError('account', e.message); reject(new Error(e.message)); });
      p.addListener('playback_error', (e) => setError('playback', e.message));
      p.addListener('autoplay_failed', () => setError('autoplay', ''));
      p.addListener('player_state_changed', handleSdkState);
      p.connect().then((ok) => { if (!ok) { window.clearTimeout(timeout); reject(new Error('Spotify player could not connect.')); } });
    });
    startPolling();
    setStatus('ready');
    return id;
  })();
  readyPromise.catch((e: unknown) => {
    readyPromise = null;
    setStatus('error');
    // Surface failures that don't come through an SDK error event (script blocked, timeout, connect refused).
    if (!lastError || lastError.kind === 'api' || lastError.kind === 'playback') setError('initialization', e instanceof Error ? e.message : String(e));
  });
  return readyPromise;
}

export function isReady(): boolean { return !!deviceId; }

async function api(path: string, init: RequestInit): Promise<void> {
  const token = await getAccessToken();
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok && res.status !== 204 && res.status !== 202) {
    let msg = `HTTP ${res.status}`;
    try { const b = await res.json() as { error?: { message?: string; reason?: string } }; msg = b.error?.message ?? msg; } catch { /* ignore */ }
    if (res.status === 403) setError('account', msg);
    else setError('api', `Spotify could not start playback: ${msg}`);
    throw new Error(msg);
  }
}

/** Start a song on the Drift device. */
export async function playUri(uri: string, positionMs = 0): Promise<void> {
  // Browsers only allow audio straight after a click. activateElement must run synchronously,
  // before any await, or Chrome treats the playback as autoplay and keeps it silent.
  unlockAudio();
  const id = await ensureReady();
  loadedUri = uri;
  hasStartedLoaded = false;
  endedFired = false;
  // Spotify often won't play on a brand-new web device until playback is transferred to it.
  if (transferredTo !== id) {
    await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [id], play: false }) }).catch(() => undefined);
    transferredTo = id;
    await new Promise((r) => setTimeout(r, 400));
  }
  const body = JSON.stringify({ uris: [uri], position_ms: Math.max(0, Math.floor(positionMs)) });
  try {
    await api(`/me/player/play?device_id=${encodeURIComponent(id)}`, { method: 'PUT', body });
  } catch (e) {
    // The device can take a moment to register with Spotify: wait and try once more.
    await new Promise((r) => setTimeout(r, 1200));
    await api(`/me/player/play?device_id=${encodeURIComponent(id)}`, { method: 'PUT', body }).catch(() => { throw e; });
  }
  if (lastError?.kind === 'playback' || lastError?.kind === 'api') lastError = null;
}

export async function pause(): Promise<void> { await player?.pause().catch(() => undefined); }
export async function resume(): Promise<void> {
  // Resuming with nothing loaded makes the SDK throw "no list was loaded": start the song instead.
  if (loadedUri && (!lastState || lastState.uri !== loadedUri)) { await playUri(loadedUri).catch(() => undefined); return; }
  await player?.resume().catch(() => undefined);
}

/** Step-by-step check for the "Test playback" button. Returns a log of what happened. */
export async function diagnose(): Promise<string[]> {
  const log: string[] = [];
  try {
    log.push('Loading Spotify player…');
    unlockAudio();
    const id = await ensureReady();
    log.push(`Player ready. Device "Drift" registered (${id.slice(0, 8)}…).`);
    await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [id], play: false }) });
    transferredTo = id;
    log.push('Playback moved to Drift. It should now show in your Spotify devices list.');
    const st = await player?.getCurrentState().catch(() => null);
    log.push(st ? 'Spotify is talking to Drift. Try playing a song now.' : 'Connected. Spotify reports nothing loaded yet, which is fine; play a song.');
  } catch (e) {
    log.push(`Stopped: ${lastError?.message ?? (e instanceof Error ? e.message : String(e))}`);
  }
  return log;
}
export async function seek(ms: number): Promise<void> { await player?.seek(Math.max(0, Math.floor(ms))).catch(() => undefined); }
export async function setVolume(v: number): Promise<void> {
  currentVolume = Math.max(0, Math.min(1, v));
  await player?.setVolume(currentVolume).catch(() => undefined);
}

let unlocked = false;
/** Call from inside a user gesture (click/key). Safe to call repeatedly. */
export function unlockAudio(): void {
  if (unlocked || !player?.activateElement) return;
  unlocked = true;
  player.activateElement().catch(() => { unlocked = false; });
}

/** The URI Drift last asked Spotify to play. */
export function loadedTrackUri(): string | null { return loadedUri; }

export function disconnectPlayer(): void {
  if (pollTimer != null) { window.clearInterval(pollTimer); pollTimer = null; }
  player?.disconnect();
  player = null;
  deviceId = null;
  readyPromise = null;
  loadedUri = null;
  lastState = null;
}
