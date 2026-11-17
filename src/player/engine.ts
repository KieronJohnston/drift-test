// Playback engine. Chooses a source per song following Settings › Playback order:
//  - local:   your own file, via one <audio> element
//  - spotify: Spotify Web Playback SDK (needs Spotify connected + Premium)
//  - youtube: YouTube IFrame player in the visible YouTube panel (needs a match: API key search or a pasted link)
//  - preview: nothing can play it yet, so a timer advances; queue, stats and Smart Flow still behave normally.
// If a source fails for a song, the engine falls back to the next one for that song.
import { useDrift } from '../store/useDrift';
import { hasLocalFile, localFileUrl } from '../lib/localFiles';
import { isConnected as spotifyConnected } from '../lib/spotify/auth';
import { findVideoId, getCachedVideoId, hasApiKey } from '../lib/youtube/match';
import * as sp from './spotifyPlayer';
import * as yt from './youtubePlayer';
import type { Source, Track } from '../types';
import { enrichLibrary } from '../lib/enrich';
import { perceptualGain } from './volume';

export type PlaybackMode = 'local' | 'spotify' | 'youtube' | 'preview' | 'none';

let audio: HTMLAudioElement | null = null;
let timer: number | null = null;
let loadedId: string | null = null;
let lastTick = 0;
let spotifyFailedFor: string | null = null;
let ytFailedFor: string | null = null;
let ytActive = false;
let ytToken = 0;

// ---- Volume + crossfade ----
// Output gain = perceptualGain(slider) × fadeMul. fadeMul dips for crossfade (fade out at the end of a
// song, fade in at the start of the next) and for the short fade on manual skip.
let fadeMul = 1;
let fadeInActive = false;   // the current song started because the previous one ended → fade it in
let fadeInPending = false;
let lastFinishAt = 0;
let skipping = false;
const FADE_IN_CAP_MS = 3000; // fade-in is capped: long fade-ins make the start of songs feel lost

function outputGain(): number {
  return perceptualGain(useDrift.getState().volume) * fadeMul;
}

/** Push the current gain to whichever player is active. */
function applyGain() {
  const g = outputGain();
  if (audio) audio.volume = Math.max(0, Math.min(1, g));
  void sp.setVolume(g);
  yt.setVolume(g);
}

function setFade(m: number) {
  const next = Math.max(0, Math.min(1, m));
  if (Math.abs(next - fadeMul) < 0.005) return;
  fadeMul = next;
  applyGain();
}

function crossfadeTick() {
  const s = useDrift.getState();
  const t = currentTrack();
  if (!t || !s.isPlaying || skipping) return;
  const cf = Math.max(0, s.settings.crossfadeSec) * 1000;
  if (cf <= 0) { if (fadeMul !== 1) setFade(1); return; }
  const pos = s.positionMs;
  const remaining = t.durationMs - pos;
  const fadeInMs = Math.min(cf, FADE_IN_CAP_MS);
  const inMul = fadeInActive ? Math.min(1, pos / fadeInMs) : 1;
  if (fadeInActive && pos >= fadeInMs) fadeInActive = false;
  const outMul = remaining <= cf ? Math.max(0, remaining / cf) : 1;
  setFade(Math.min(inMul, outMul));
  // Advance once the fade-out has reached silence (players report position in 250–500ms steps).
  if (remaining <= 300 && pos > 0) finishTrack(false);
}

function youtubePossible(t: Track): boolean {
  if (ytFailedFor === t.id) return false;
  const cached = getCachedVideoId(t.id);
  if (cached === null) return false; // looked up before: no match
  return t.sources.includes('youtube') || !!t.youtubeId || !!cached || hasApiKey();
}

export function playbackModeFor(t: Track | null): PlaybackMode {
  if (!t) return 'none';
  const { sourceOrder, enabledSources } = useDrift.getState().settings;
  for (const src of sourceOrder) {
    if (!enabledSources[src]) continue;
    if (src === 'local' && t.sources.includes('local') && hasLocalFile(t.localFileId)) return 'local';
    if (src === 'spotify' && t.spotifyUri && spotifyConnected() && spotifyFailedFor !== t.id) return 'spotify';
    if (src === 'youtube' && youtubePossible(t)) return 'youtube';
  }
  return 'preview';
}

/** The source Drift will use for this track (for badges and the YouTube panel). */
export function activeSource(t: Track | null): Source | null {
  const mode = playbackModeFor(t);
  if (!t || mode === 'none') return null;
  if (mode !== 'preview') return mode;
  return t.sources.find((s) => s !== 'local') ?? t.sources[0] ?? null;
}

function stopTimer() {
  if (timer != null) { window.clearInterval(timer); timer = null; }
}

function startPreviewTimer() {
  if (timer != null) return;
  lastTick = performance.now();
  timer = window.setInterval(() => {
    const st = useDrift.getState();
    const tr = st.currentId ? st.tracks[st.currentId] : null;
    if (!tr) return;
    const now = performance.now();
    const pos = st.positionMs + (now - lastTick);
    lastTick = now;
    if (pos >= tr.durationMs) { stopTimer(); finishTrack(false); }
    else st.setPosition(pos);
  }, 250);
}

function finishTrack(skipped: boolean) {
  // Several things can report the end of the same song (player event, preview timer, crossfade): only act once.
  const now = Date.now();
  if (now - lastFinishAt < 1500) return;
  lastFinishAt = now;
  fadeInPending = !skipped && useDrift.getState().settings.crossfadeSec > 0;
  const s = useDrift.getState();
  if (s.currentId) s.recordPlay(s.currentId, s.positionMs, skipped);
  s.next();
}

async function startYouTube(t: Track, startMs: number, autoplay: boolean) {
  const token = ++ytToken;
  const id = await findVideoId(t);
  if (token !== ytToken) return; // song changed while searching
  if (!id || !yt.isAttached()) {
    ytActive = false;
    if (!id) { ytFailedFor = t.id; reload(); }
    else if (useDrift.getState().isPlaying) startPreviewTimer();
    return;
  }
  ytActive = true;
  stopTimer();
  // Remember the match on the track so the YouTube badge shows.
  const s = useDrift.getState();
  const cur = s.tracks[t.id];
  if (cur && (cur.youtubeId !== id || !cur.sources.includes('youtube'))) {
    s.upsertTracks([{ ...cur, youtubeId: id, sources: cur.sources.includes('youtube') ? cur.sources : [...cur.sources, 'youtube'] }]);
  }
  yt.setVolume(outputGain());
  await yt.loadVideo(id, startMs, autoplay);
}

let sync: () => void = () => {};
/** Force the current song to be re-resolved (after a source fails). */
function reload() { loadedId = null; sync(); }

export function startEngine() {
  if (audio) return;
  audio = new Audio();
  audio.preload = 'auto';
  audio.addEventListener('timeupdate', () => {
    if (audio && playbackModeFor(currentTrack()) === 'local') useDrift.getState().setPosition(audio.currentTime * 1000);
  });
  audio.addEventListener('ended', () => finishTrack(false));

  sp.onState((st) => {
    const s = useDrift.getState();
    const t = currentTrack();
    if (!t || playbackModeFor(t) !== 'spotify' || st.uri !== t.spotifyUri) return;
    s.setPosition(st.positionMs);
    if (st.ended) finishTrack(false);
  });

  yt.onState((u) => {
    if (!ytActive) return;
    const s = useDrift.getState();
    s.setPosition(u.positionMs);
    const t = currentTrack();
    if (t && u.durationMs > 0 && Math.abs(t.durationMs - u.durationMs) > 2000) {
      s.upsertTracks([{ ...t, durationMs: Math.round(u.durationMs) }]);
    }
    if (u.ended) { ytActive = false; finishTrack(false); }
  });
  yt.onError(() => {
    const t = currentTrack();
    ytActive = false;
    if (t) { ytFailedFor = t.id; reload(); }
  });
  window.addEventListener('drift-yt-manual', ((e: CustomEvent<{ trackId: string }>) => {
    const t = currentTrack();
    if (t && t.id === e.detail.trackId) { ytFailedFor = null; reload(); }
  }) as EventListener);

  // Load Spotify's player as soon as the app opens (not on the first click), and unlock audio on
  // the user's first click or key press so playback isn't blocked as autoplay.
  if (spotifyConnected()) void sp.ensureReady().catch(() => undefined);
  // Look up sound data / genres for songs that lack them, once the saved library has loaded.
  const kickEnrich = () => window.setTimeout(() => void enrichLibrary(), 1500);
  if (useDrift.persist.hasHydrated()) kickEnrich(); else useDrift.persist.onFinishHydration(kickEnrich);
  const unlock = () => { sp.unlockAudio(); };
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });

  sync = () => {
    const s = useDrift.getState();
    const t = currentTrack();
    const mode = playbackModeFor(t);
    applyGain();

    let justLoaded = false;
    if (t && t.id !== loadedId) {
      loadedId = t.id;
      justLoaded = true;
      // New song: fade in only if the previous one ended naturally with crossfade on.
      fadeInActive = fadeInPending;
      fadeInPending = false;
      fadeMul = fadeInActive ? 0 : 1;
      stopTimer();
      ytActive = false; ytToken++; yt.stop();
      if (mode !== 'spotify' && sp.loadedTrackUri()) void sp.pause();
      if (mode === 'local' && audio) {
        audio.src = localFileUrl(t.localFileId!) ?? '';
        audio.currentTime = s.positionMs / 1000;
      } else if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
      if (mode === 'spotify' && s.isPlaying) {
        sp.playUri(t.spotifyUri!, s.positionMs).catch(() => { spotifyFailedFor = t.id; reload(); });
      }
      if (mode === 'youtube') {
        // The YouTube panel mounts on this render; wait a tick so it can attach its host element.
        window.setTimeout(() => void startYouTube(t, s.positionMs, useDrift.getState().isPlaying), 0);
      }
    }
    if (justLoaded) applyGain();
    if (!t) { audio?.pause(); stopTimer(); void sp.pause(); yt.pause(); return; }

    if (mode === 'local' && audio) {
      if (s.isPlaying && audio.paused) void audio.play().catch(() => useDrift.setState({ isPlaying: false }));
      if (!s.isPlaying && !audio.paused) audio.pause();
    } else if (mode === 'spotify') {
      stopTimer();
      if (justLoaded) return; // playUri was just called above; don't also resume/replay
      if (s.isPlaying) {
        if (sp.loadedTrackUri() !== t.spotifyUri) sp.playUri(t.spotifyUri!, s.positionMs).catch(() => { spotifyFailedFor = t.id; reload(); });
        else void sp.resume();
      } else void sp.pause();
    } else if (mode === 'youtube' && ytActive) {
      stopTimer();
      if (s.isPlaying) yt.play(); else yt.pause();
    } else {
      // preview mode (also while a YouTube match is being looked up)
      if (s.isPlaying) startPreviewTimer(); else stopTimer();
    }
  };

  let prev = { id: useDrift.getState().currentId, playing: useDrift.getState().isPlaying, vol: useDrift.getState().volume };
  useDrift.subscribe((s) => {
    if (s.currentId !== prev.id || s.isPlaying !== prev.playing || s.volume !== prev.vol) {
      prev = { id: s.currentId, playing: s.isPlaying, vol: s.volume };
      sync();
    }
  });
  window.setInterval(crossfadeTick, 100);
  sync();
}

function currentTrack(): Track | null {
  const s = useDrift.getState();
  return s.currentId ? s.tracks[s.currentId] ?? null : null;
}

/** Seek that also moves whichever real player is active. */
export function seekTo(ms: number) {
  const s = useDrift.getState();
  s.seek(ms);
  const t = currentTrack();
  const mode = playbackModeFor(t);
  if (audio && mode === 'local') audio.currentTime = ms / 1000;
  if (mode === 'spotify') void sp.seek(ms);
  if (mode === 'youtube' && ytActive) yt.seek(ms);
}

/** User pressed Next: counts as a skip if it's early in the song. */
export function skipNext() {
  if (skipping) return;
  const s = useDrift.getState();
  if (s.currentId) s.recordPlay(s.currentId, s.positionMs, s.positionMs < 30000);
  fadeInPending = false;
  const mode = playbackModeFor(currentTrack());
  const audible = s.isPlaying && (mode === 'local' || mode === 'spotify' || (mode === 'youtube' && ytActive));
  if (!audible) { s.next(); return; }
  // Short fade (~0.4s) so a manual skip doesn't cut off abruptly.
  skipping = true;
  const start = fadeMul;
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 400);
    setFade(start * (1 - k));
    if (k < 1) { window.setTimeout(step, 40); return; }
    skipping = false;
    useDrift.getState().next();
  };
  step();
}
