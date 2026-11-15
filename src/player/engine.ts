// Playback engine. One <audio> element for local files.
// Spotify and YouTube playback need accounts/keys that aren't set up yet, so those tracks run in
// "preview mode": the timer advances so queue, stats and Smart Flow behave exactly as they will later.
import { useDrift } from '../store/useDrift';
import { hasLocalFile, localFileUrl } from '../lib/localFiles';
import type { Source, Track } from '../types';

let audio: HTMLAudioElement | null = null;
let timer: number | null = null;
let loadedId: string | null = null;
let lastTick = 0;

export type PlaybackMode = 'local' | 'preview' | 'none';

export function playbackModeFor(t: Track | null): PlaybackMode {
  if (!t) return 'none';
  const order = useDrift.getState().settings.sourceOrder;
  const enabled = useDrift.getState().settings.enabledSources;
  for (const src of order) {
    if (!enabled[src] || !t.sources.includes(src)) continue;
    if (src === 'local' && hasLocalFile(t.localFileId)) return 'local';
    if (src === 'spotify' || src === 'youtube') return 'preview';
  }
  return t.sources.includes('local') && hasLocalFile(t.localFileId) ? 'local' : 'preview';
}

/** The source Drift will actually use for this track, following the user's playback order. */
export function activeSource(t: Track | null): Source | null {
  if (!t) return null;
  const { sourceOrder, enabledSources } = useDrift.getState().settings;
  for (const src of sourceOrder) {
    if (!enabledSources[src] || !t.sources.includes(src)) continue;
    if (src === 'local' && !hasLocalFile(t.localFileId)) continue;
    return src;
  }
  return t.sources.find((s) => s !== 'local') ?? t.sources[0] ?? null;
}

function stopTimer() {
  if (timer != null) { window.clearInterval(timer); timer = null; }
}

function finishTrack(skipped: boolean) {
  const s = useDrift.getState();
  if (s.currentId) s.recordPlay(s.currentId, s.positionMs, skipped);
  s.next();
}

export function startEngine() {
  if (audio) return;
  audio = new Audio();
  audio.preload = 'auto';
  audio.addEventListener('timeupdate', () => {
    if (!audio) return;
    useDrift.getState().setPosition(audio.currentTime * 1000);
  });
  audio.addEventListener('ended', () => finishTrack(false));

  const sync = () => {
    const s = useDrift.getState();
    const t = s.currentId ? s.tracks[s.currentId] ?? null : null;
    const mode = playbackModeFor(t);
    if (audio) audio.volume = s.volume;

    if (t && t.id !== loadedId) {
      loadedId = t.id;
      stopTimer();
      if (mode === 'local' && audio) {
        audio.src = localFileUrl(t.localFileId!) ?? '';
        audio.currentTime = 0;
      } else if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
    }
    if (!t) { audio?.pause(); stopTimer(); return; }

    if (mode === 'local' && audio) {
      if (s.isPlaying && audio.paused) void audio.play().catch(() => useDrift.setState({ isPlaying: false }));
      if (!s.isPlaying && !audio.paused) audio.pause();
    } else {
      if (s.isPlaying && timer == null) {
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
      if (!s.isPlaying) stopTimer();
    }
  };

  let prev = { id: useDrift.getState().currentId, playing: useDrift.getState().isPlaying, vol: useDrift.getState().volume };
  useDrift.subscribe((s) => {
    if (s.currentId !== prev.id || s.isPlaying !== prev.playing || s.volume !== prev.vol) {
      prev = { id: s.currentId, playing: s.isPlaying, vol: s.volume };
      sync();
    }
  });
  sync();
}

/** Seek that also moves the real audio element. */
export function seekTo(ms: number) {
  const s = useDrift.getState();
  s.seek(ms);
  const t = s.currentId ? s.tracks[s.currentId] : null;
  if (audio && playbackModeFor(t ?? null) === 'local') audio.currentTime = ms / 1000;
}

/** User pressed Next: counts as a skip if it's early in the song. */
export function skipNext() {
  const s = useDrift.getState();
  if (s.currentId) s.recordPlay(s.currentId, s.positionMs, s.positionMs < 30000);
  s.next();
}
