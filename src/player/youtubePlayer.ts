// YouTube IFrame Player wrapper. The player must stay visible (YouTube terms), so it renders into a
// host element owned by <YouTubePanel/>. The engine drives it through this small API.

/* ---- Minimal YT IFrame API typings (only what we use) ---- */
interface YTPlayer {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}
interface YTPlayerEvent { target: YTPlayer; data: number }
interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: YTPlayerEvent) => void;
        onStateChange?: (e: YTPlayerEvent) => void;
        onError?: (e: YTPlayerEvent) => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number; UNSTARTED: number };
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTStateUpdate {
  positionMs: number;
  durationMs: number;
  playing: boolean;
  ended: boolean;
}

export type YTErrorKind = 'not-found' | 'embed-disabled' | 'invalid' | 'html5' | 'unknown';

const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

let apiPromise: Promise<YTNamespace> | null = null;
let host: HTMLElement | null = null;
let player: YTPlayer | null = null;
let readyPromise: Promise<YTPlayer> | null = null;
let poll: number | null = null;
let pendingVolume = 6; // output gain ×100 (engine applies the perceptual curve)
let currentVideoId: string | null = null;

const stateListeners = new Set<(s: YTStateUpdate) => void>();
const errorListeners = new Set<(kind: YTErrorKind, code: number) => void>();

function loadApi(): Promise<YTNamespace> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    if (window.YT?.Player) { resolve(window.YT); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    document.head.appendChild(s);
  });
  return apiPromise;
}

function emit() {
  if (!player) return;
  const st = player.getPlayerState();
  const update: YTStateUpdate = {
    positionMs: Math.max(0, player.getCurrentTime() * 1000),
    durationMs: Math.max(0, player.getDuration() * 1000),
    playing: st === STATE.PLAYING || st === STATE.BUFFERING,
    ended: st === STATE.ENDED,
  };
  stateListeners.forEach((cb) => cb(update));
}

function startPoll() {
  if (poll != null) return;
  poll = window.setInterval(emit, 250);
}
function stopPoll() {
  if (poll != null) { window.clearInterval(poll); poll = null; }
}

function errorKind(code: number): YTErrorKind {
  if (code === 100) return 'not-found';
  if (code === 101 || code === 150) return 'embed-disabled';
  if (code === 2) return 'invalid';
  if (code === 5) return 'html5';
  return 'unknown';
}

/** Called by <YouTubePanel/> with the element the iframe should live in (null on unmount). */
export function attachHost(el: HTMLElement | null) {
  if (el === host) return;
  if (!el) {
    // Panel unmounted: tear down so a new host gets a fresh player.
    stopPoll();
    player?.destroy();
    player = null;
    readyPromise = null;
    host = null;
    currentVideoId = null;
    return;
  }
  host = el;
  readyPromise = null;
  player = null;
}

/** Resolves once the iframe player exists inside the attached host. */
export function ensureReady(): Promise<YTPlayer> {
  if (readyPromise) return readyPromise;
  readyPromise = loadApi().then((YT) => new Promise<YTPlayer>((resolve, reject) => {
    if (!host) { reject(new Error('YouTube panel is not mounted')); readyPromise = null; return; }
    // YT replaces the element it is given, so give it a child div.
    const mount = document.createElement('div');
    host.innerHTML = '';
    host.appendChild(mount);
    new YT.Player(mount, {
      width: '100%',
      height: '100%',
      playerVars: { playsinline: 1, controls: 0, modestbranding: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: (e) => {
          player = e.target;
          player.setVolume(pendingVolume);
          resolve(player);
        },
        onStateChange: (e) => {
          if (e.data === STATE.PLAYING) startPoll();
          else stopPoll();
          emit();
        },
        onError: (e) => {
          stopPoll();
          errorListeners.forEach((cb) => cb(errorKind(e.data), e.data));
        },
      },
    });
  }));
  return readyPromise;
}

export function isAttached(): boolean {
  return host != null;
}

export async function loadVideo(videoId: string, startMs = 0, autoplay = true) {
  const p = await ensureReady();
  currentVideoId = videoId;
  const opts = { videoId, startSeconds: Math.max(0, startMs / 1000) };
  if (autoplay) p.loadVideoById(opts);
  else p.cueVideoById(opts);
}

export function currentVideo(): string | null {
  return currentVideoId;
}

export function play() {
  player?.playVideo();
}

export function pause() {
  player?.pauseVideo();
  stopPoll();
}

export function seek(ms: number) {
  player?.seekTo(Math.max(0, ms / 1000), true);
}

/** 0..1 */
export function setVolume(v: number) {
  // YouTube only takes whole numbers 0–100; keep tiny non-zero gains audible-but-quiet rather than silent.
  const g = Math.max(0, Math.min(1, v));
  pendingVolume = g === 0 ? 0 : Math.max(1, Math.round(g * 100));
  player?.setVolume(pendingVolume);
}

export function stop() {
  stopPoll();
  player?.pauseVideo();
  currentVideoId = null;
}

export function onState(cb: (s: YTStateUpdate) => void): () => void {
  stateListeners.add(cb);
  return () => { stateListeners.delete(cb); };
}

export function onError(cb: (kind: YTErrorKind, code: number) => void): () => void {
  errorListeners.add(cb);
  return () => { errorListeners.delete(cb); };
}
