// Single app store. Persisted to IndexedDB (histories can be tens of MB, too big for localStorage).
import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { Play, Playlist, QueueItem, Settings, Track } from '../types';
import { makeSampleLibrary } from '../data/sample';
import { buildFlow, pickMoodSeed } from '../lib/smartflow';
import { collapsePlays, samePlays } from '../lib/plays';

// Saving: the store changes several times a second while music plays (song position), but the saved
// fields only change occasionally. Compare each saved field by reference and write only when one changed,
// straight away, so nothing is lost on reload and a large history isn't re-saved constantly.
//
// Listening history is never overwritten blindly: each write merges with what's already saved, so a second
// Drift tab (or anything that saves before your data has loaded) can't wipe listens another tab just saved.
// Clearing history bumps `playsEpoch`, which tells the merge that the old plays are meant to be gone.
type Saved = { plays?: Play[]; playsEpoch?: number } & Record<string, unknown>;
let lastSaved: Record<string, unknown> | null = null;
let pending: { name: string; value: StorageValue<unknown> } | null = null;
let writing: Promise<void> | null = null;
const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('drift-store') : null;

async function readSaved(name: string): Promise<StorageValue<Saved> | null> {
  const raw = await idbGet<string>(name);
  if (!raw) return null;
  try { return JSON.parse(raw) as StorageValue<Saved>; } catch { return null; }
}

/** Combine this tab's plays with the saved ones. Returns the plays and epoch that should win. */
function mergeWithSaved(mine: Play[], myEpoch: number, saved: Saved | undefined): { plays: Play[]; epoch: number } {
  const savedEpoch = saved?.playsEpoch ?? 0;
  const savedPlays = saved?.plays ?? [];
  if (savedEpoch > myEpoch) return { plays: savedPlays, epoch: savedEpoch }; // history was cleared elsewhere
  if (savedEpoch < myEpoch) return { plays: mine, epoch: myEpoch };          // this tab cleared it
  return { plays: collapsePlays(mine, savedPlays), epoch: myEpoch };
}

/** Bring this tab's in-memory plays up to date with a merge result (only once saved data has loaded). */
// Merge rather than replace: the saved snapshot can be older than memory (e.g. an import added plays while
// the previous save was being written), and replacing would throw those new plays away.
function adoptPlays(plays: Play[], epoch: number) {
  const st = useDrift.getState();
  if (!useDrift.persist.hasHydrated()) return;
  if (epoch < st.playsEpoch) return; // memory was cleared after this snapshot
  const next = epoch > st.playsEpoch ? plays : collapsePlays(st.plays, plays);
  if (st.playsEpoch === epoch && samePlays(st.plays, next)) return;
  useDrift.setState({ plays: next, playsEpoch: epoch });
}

async function flushWrites() {
  while (pending) {
    const { name, value } = pending;
    pending = null;
    const state = { ...(value.state as Saved) };
    const saved = await readSaved(name);
    const merged = mergeWithSaved(state.plays ?? [], state.playsEpoch ?? 0, saved?.state);
    state.plays = merged.plays;
    state.playsEpoch = merged.epoch;
    await idbSet(name, JSON.stringify({ ...value, state }));
    adoptPlays(merged.plays, merged.epoch);
    channel?.postMessage({ type: 'saved', name });
  }
}

const idbStorage: PersistStorage<unknown> = {
  getItem: async (name) => readSaved(name) as Promise<StorageValue<unknown> | null>,
  setItem: async (name, value) => {
    const state = value.state as Record<string, unknown>;
    if (lastSaved && Object.keys(state).every((k) => state[k] === lastSaved![k])) return;
    lastSaved = { ...state };
    pending = { name, value };
    if (!writing) writing = flushWrites().finally(() => { writing = null; });
    await writing;
  },
  removeItem: async (name) => { lastSaved = null; await idbDel(name); },
};

/** Another tab saved (or this tab came back into view): pick up any listens it recorded. */
async function refreshPlaysFromDisk() {
  if (!useDrift.persist.hasHydrated()) return;
  const saved = await readSaved(STORE_NAME);
  if (!saved) return;
  const st = useDrift.getState();
  const merged = mergeWithSaved(st.plays, st.playsEpoch, saved.state);
  adoptPlays(merged.plays, merged.epoch);
}
const STORE_NAME = 'drift-store-v1';

export type Repeat = 'off' | 'all' | 'one';

export const defaultSettings: Settings = {
  displayName: '',
  username: '',
  accent: 'blue',
  sourceOrder: ['spotify', 'local', 'youtube'],
  enabledSources: { spotify: true, local: true, youtube: true },
  shuffleDefault: false,
  crossfadeSec: 0,
  normalise: true,
  normaliseLevel: 'normal',
  autoFollow: true,
  flowMode: 'balanced',
  playlistsSteer: true,
  playlistFirst: true,
  allowYoutubeOnly: true,
  hideExplicit: false,
  countPlayAfterSec: 30,
  hasOnboarded: false,
  startMood: null,
};

const uid = () => Math.random().toString(36).slice(2, 10);

// Play recording: every time a song stops being the current song (it ended, you skipped, you clicked
// another song, picked from Up next, started a playlist or a mood flow...) the outgoing song is
// recorded once. `playInstance` increases each time a song (re)starts; `recordedInstance` makes
// sure one listen is never recorded twice.
let playInstance = 0;
// Listening time measured by the clock while playing, independent of what any player reports.
const listen = { instance: -1, ms: 0, last: 0 };
// The play recorded early (once it passed the "count a play after" setting), so it can be finalised later.
let earlyRecord: { instance: number; ts: string } | null = null;
let recordedInstance = -1;
const nowIso = () => new Date().toISOString();

export interface DriftState {
  // library
  tracks: Record<string, Track>;
  playlists: Playlist[];
  plays: Play[];
  /** Bumped whenever listening history is cleared (see saving above). */
  playsEpoch: number;
  usingSample: boolean;
  // player
  currentId: string | null;
  isPlaying: boolean;
  positionMs: number;
  /** Increases when the current song starts again from the top (replay, Previous, Repeat one). Not saved. */
  restartToken: number;
  volume: number;
  shuffle: boolean;
  repeat: Repeat;
  queue: QueueItem[];
  history: string[];
  /** Which playlist (if any) the current song is playing from. */
  playingFromPlaylistId: string | null;
  /** Why the current song is playing (from its queue item), shown in "Why this song". */
  currentReason: string | null;
  /** Mood chosen from a Smart Flow / mood tile; keeps steering Up next until the user picks a song themselves. */
  flowMood: string | null;
  // ui
  navCollapsed: boolean;
  panelOpen: boolean;
  // settings
  settings: Settings;

  // library actions
  upsertTracks: (tracks: Track[]) => void;
  importPlays: (plays: Play[]) => { added: number; skippedDuplicates: number };
  loadSample: () => void;
  clearImportedHistory: () => void;
  clearEverything: () => void;
  /** Remove only the sample songs, plays and playlists; your own library and listening stay. */
  clearSample: () => void;
  createPlaylist: (name: string, trackIds?: string[], opts?: { origin?: Playlist['origin']; description?: string }) => string;
  updatePlaylist: (id: string, patch: Partial<Pick<Playlist, 'name' | 'description' | 'trackIds' | 'hue'>>) => void;
  deletePlaylist: (id: string) => void;
  addToPlaylist: (playlistId: string, trackId: string) => void;
  removeFromPlaylist: (playlistId: string, trackId: string) => void;
  togglePin: (playlistId: string) => void;
  /** Add or update playlists by id (used by Spotify sync); keeps the user's pin. */
  upsertPlaylists: (lists: Playlist[]) => void;
  // player actions
  /** `advancing` = called by next() (keep the queue as is); otherwise a click on a playlist song rebuilds the playlist part of Up next honouring shuffle. */
  playTrack: (trackId: string, opts?: { playlistId?: string; queue?: QueueItem[]; reason?: string; keepMood?: boolean; advancing?: boolean }) => void;
  /** Switch straight to a song that fits `mood` and rebuild Up next around it. Returns false if no songs have sound data yet. */
  startMoodFlow: (mood: string) => boolean;
  playPlaylist: (playlistId: string, opts?: { shuffle?: boolean }) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (ms: number) => void;
  setPosition: (ms: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  enqueue: (trackId: string, reason?: string) => void;
  refillFlow: () => void;
  recordPlay: (trackId: string, msPlayed: number, skipped: boolean) => void;
  /** Record the song that's currently playing (if listened to for ≥1s and not already recorded). */
  recordCurrent: (reason?: 'ended' | 'skipped' | 'switched') => void;
  /** Click a song in Up next: play it now, drop the songs before it, keep the ones after. */
  playFromQueue: (index: number) => void;
  // ui/settings
  toggleNav: () => void;
  setPanelOpen: (open: boolean) => void;
  setSettings: (patch: Partial<Settings>) => void;
}

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const useDrift = create<DriftState>()(
  persist(
    (set, get) => ({
      tracks: {},
      playlists: [
        { id: 'liked', name: 'Liked Songs', trackIds: [], pinned: true, createdAt: nowIso(), updatedAt: nowIso(), origin: 'drift', hue: 220 },
      ],
      plays: [],
      playsEpoch: 0,
      usingSample: false,
      currentId: null,
      isPlaying: false,
      positionMs: 0,
      restartToken: 0,
      volume: 0.7,
      shuffle: false,
      repeat: 'off',
      queue: [],
      history: [],
      playingFromPlaylistId: null,
      currentReason: null,
      flowMood: null,
      navCollapsed: false,
      panelOpen: true,
      settings: defaultSettings,

      upsertTracks: (list) => set((s) => {
        const tracks = { ...s.tracks };
        for (const t of list) tracks[t.id] = { ...tracks[t.id], ...t };
        return { tracks };
      }),

      importPlays: (incoming) => {
        const existing = new Set(get().plays.map((p) => `${p.ts}|${p.master_metadata_track_name}`));
        const fresh = incoming.filter((p) => !existing.has(`${p.ts}|${p.master_metadata_track_name}`));
        set((s) => ({ plays: [...s.plays, ...fresh].sort((a, b) => a.ts.localeCompare(b.ts)) }));
        return { added: fresh.length, skippedDuplicates: incoming.length - fresh.length };
      },

      loadSample: () => {
        // Sample data is added alongside your own library (never replaces it), so clearing it later is safe.
        // Loading it again (e.g. from the welcome screen on another day) replaces the old copy instead of doubling it.
        if (get().usingSample || Object.keys(get().tracks).some((id) => id.startsWith('sample-'))) get().clearSample();
        const { tracks, playlists, plays } = makeSampleLibrary();
        set((s) => {
          const sampleLiked = playlists.find((p) => p.id === 'liked')?.trackIds ?? [];
          const mine = s.playlists.map((p) => (p.id === 'liked' ? { ...p, trackIds: [...p.trackIds, ...sampleLiked.filter((id) => !p.trackIds.includes(id))] } : p));
          return {
            tracks: { ...s.tracks, ...Object.fromEntries(tracks.map((t) => [t.id, t])) },
            playlists: [...mine, ...playlists.filter((p) => p.id !== 'liked' && !s.playlists.some((x) => x.id === p.id))],
            plays: [...s.plays, ...plays].sort((a, b) => a.ts.localeCompare(b.ts)),
            usingSample: true,
          };
        });
      },

      clearSample: () => {
        const isSample = (id?: string | null) => !!id && id.startsWith('sample-');
        set((s) => ({
          tracks: Object.fromEntries(Object.entries(s.tracks).filter(([id]) => !isSample(id))),
          plays: s.plays.filter((p) => !isSample(p.trackId)),
          playsEpoch: s.playsEpoch + 1,
          playlists: s.playlists
            .filter((p) => !(p.name.startsWith('Sample Playlist') && /^pl-\d+$/.test(p.id)))
            .map((p) => ({ ...p, trackIds: p.trackIds.filter((id) => !isSample(id)) })),
          queue: s.queue.filter((q) => !isSample(q.trackId)),
          history: s.history.filter((id) => !isSample(id)),
          ...(isSample(s.currentId) ? { currentId: null, isPlaying: false, positionMs: 0 } : {}),
          usingSample: false,
        }));
      },

      clearImportedHistory: () => set((s) => ({ plays: [], playsEpoch: s.playsEpoch + 1 })),

      clearEverything: () => set((s) => ({
        playsEpoch: s.playsEpoch + 1,
        tracks: {}, plays: [], usingSample: false, queue: [], history: [], currentId: null, isPlaying: false, positionMs: 0,
        playlists: [{ id: 'liked', name: 'Liked Songs', trackIds: [], pinned: true, createdAt: nowIso(), updatedAt: nowIso(), origin: 'drift', hue: 220 }],
      })),

      createPlaylist: (name, trackIds = [], opts) => {
        const id = `pl-${uid()}`;
        set((s) => ({ playlists: [...s.playlists, { id, name, trackIds, description: opts?.description, createdAt: nowIso(), updatedAt: nowIso(), origin: opts?.origin ?? 'drift', hue: Math.floor(Math.random() * 360) }] }));
        return id;
      },
      updatePlaylist: (id, patch) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: nowIso() } : p)) })),
      deletePlaylist: (id) => set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id || p.id === 'liked') })),
      addToPlaylist: (playlistId, trackId) => {
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === playlistId && !p.trackIds.includes(trackId) ? { ...p, trackIds: [...p.trackIds, trackId], updatedAt: nowIso() } : p)),
        }));
        // Songs in the playing playlist go into Up next before Smart Flow.
        const st = get();
        if (st.settings.playlistFirst && st.playingFromPlaylistId === playlistId && trackId !== st.currentId && !st.queue.some((q) => q.trackId === trackId)) {
          const firstFlow = st.queue.findIndex((q) => q.from === 'flow');
          const item: QueueItem = { trackId, reason: 'in your playlist', from: 'playlist' };
          const queue = st.queue.slice();
          queue.splice(firstFlow === -1 ? queue.length : firstFlow, 0, item);
          set({ queue });
        }
      },
      removeFromPlaylist: (playlistId, trackId) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((t) => t !== trackId), updatedAt: nowIso() } : p)) })),
      upsertPlaylists: (lists) => set((s) => {
        const byId = new Map(s.playlists.map((p) => [p.id, p]));
        for (const p of lists) {
          const prev = byId.get(p.id);
          byId.set(p.id, prev ? { ...prev, name: p.name, description: p.description, trackIds: p.trackIds, updatedAt: p.updatedAt } : p);
        }
        return { playlists: Array.from(byId.values()) };
      }),
      togglePin: (playlistId) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, pinned: !p.pinned } : p)) })),

      playTrack: (trackId, opts) => {
        get().recordCurrent('switched');
        playInstance++;
        const st = get();
        const prevId = st.currentId;
        let queue = opts?.queue ?? st.queue.filter((q) => q.trackId !== trackId);
        // "Shuffle by default": clicking a song in a playlist turns shuffle on.
        if (opts?.playlistId && !opts.advancing && st.settings.shuffleDefault && !st.shuffle) {
          set({ shuffle: true });
          st.shuffle = true;
        }
        // Clicking a song inside a playlist: with shuffle on, the rest of the playlist follows in a fresh
        // shuffled order (shuffle stays on). With shuffle off, the caller's order (songs after the click) is kept.
        if (opts?.playlistId && !opts.advancing && st.shuffle) {
          const pl = st.playlists.find((p) => p.id === opts.playlistId);
          if (pl) {
            const rest = shuffled(pl.trackIds.filter((id) => id !== trackId && st.tracks[id]));
            queue = rest.map((id) => ({ trackId: id, reason: 'in your playlist', from: 'playlist' as const }));
          }
        }
        set({
          currentId: trackId,
          isPlaying: true,
          positionMs: 0,
          ...(trackId === prevId ? { restartToken: st.restartToken + 1 } : {}),
          playingFromPlaylistId: opts?.playlistId ?? null,
          currentReason: opts?.reason ?? null,
          flowMood: opts?.keepMood ? st.flowMood : null,
          history: prevId && prevId !== trackId ? [...st.history, prevId].slice(-200) : st.history,
          queue,
        });
        get().refillFlow();
      },

      startMoodFlow: (mood) => {
        const st = get();
        // Prefer a song you haven't just heard; in a small library fall back to recent songs, then even the current one.
        const all = Object.values(st.tracks);
        const current = st.currentId ? [st.currentId] : [];
        const seed = pickMoodSeed(mood, all, new Set<string>([...current, ...st.history.slice(-20)]))
          ?? pickMoodSeed(mood, all, new Set<string>(current))
          ?? pickMoodSeed(mood, all, new Set<string>());
        if (!seed) return false; // no song has sound details yet
        // Clear the old Up next (it followed the previous song) so the new flow is built around this mood.
        get().playTrack(seed.id, { queue: [], reason: `Smart Flow: fits your ${mood.toLowerCase()} mood` });
        set({ flowMood: mood, queue: [] });
        get().refillFlow();
        return true;
      },

      playPlaylist: (playlistId, opts) => {
        const st = get();
        const pl = st.playlists.find((p) => p.id === playlistId);
        if (!pl || !pl.trackIds.length) return;
        const doShuffle = opts?.shuffle ?? (st.settings.shuffleDefault || st.shuffle);
        const order = doShuffle ? shuffled(pl.trackIds) : pl.trackIds.slice();
        const [first, ...rest] = order;
        set({ shuffle: doShuffle });
        get().playTrack(first, { playlistId, queue: rest.map((id) => ({ trackId: id, reason: 'in your playlist', from: 'playlist' as const })), advancing: true });
      },

      togglePlay: () => set((s) => ({ isPlaying: s.currentId ? !s.isPlaying : false })),

      next: () => {
        get().recordCurrent();
        const st = get();
        if (st.repeat === 'one' && st.currentId) { playInstance++; set((s) => ({ positionMs: 0, isPlaying: true, restartToken: s.restartToken + 1 })); return; }
        const [head, ...rest] = st.queue;
        if (!head) {
          if (st.repeat === 'all' && st.playingFromPlaylistId) { get().playPlaylist(st.playingFromPlaylistId); return; }
          playInstance++; // pressing play again later counts as a new listen
          set({ isPlaying: false, positionMs: 0 });
          return;
        }
        get().playTrack(head.trackId, { playlistId: st.playingFromPlaylistId ?? undefined, queue: rest, reason: head.reason, keepMood: true, advancing: true });
      },

      prev: () => {
        get().recordCurrent('switched');
        playInstance++;
        const st = get();
        if (st.positionMs > 3000 || !st.history.length) { set((s) => ({ positionMs: 0, isPlaying: true, restartToken: s.restartToken + 1 })); return; }
        const prevId = st.history[st.history.length - 1];
        const queue = st.currentId ? [{ trackId: st.currentId, reason: 'played before', from: 'manual' as const }, ...st.queue] : st.queue;
        set({ currentId: prevId, history: st.history.slice(0, -1), queue, positionMs: 0, isPlaying: true });
      },

      seek: (ms) => set({ positionMs: Math.max(0, ms) }),
      setPosition: (ms) => set({ positionMs: ms }),
      setVolume: (v) => set({ volume: Math.max(0, Math.min(1, v)) }),

      toggleShuffle: () => {
        const st = get();
        const shuffle = !st.shuffle;
        // Shuffle only reorders playlist songs; Smart Flow stays after them.
        const pl = st.queue.filter((q) => q.from === 'playlist');
        const others = st.queue.filter((q) => q.from !== 'playlist');
        const ordered = shuffle ? shuffled(pl) : (() => {
          const playlist = st.playlists.find((p) => p.id === st.playingFromPlaylistId);
          if (!playlist) return pl;
          return pl.slice().sort((a, b) => playlist.trackIds.indexOf(a.trackId) - playlist.trackIds.indexOf(b.trackId));
        })();
        set({ shuffle, queue: [...ordered, ...others] });
      },
      cycleRepeat: () => set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })),

      enqueue: (trackId, reason = 'added by you') => set((s) => {
        const firstFlow = s.queue.findIndex((q) => q.from === 'flow');
        const queue = s.queue.slice();
        queue.splice(firstFlow === -1 ? queue.length : firstFlow, 0, { trackId, reason, from: 'manual' });
        return { queue };
      }),

      refillFlow: () => {
        const st = get();
        if (!st.settings.autoFollow || !st.currentId) return;
        const flowCount = st.queue.filter((q) => q.from === 'flow').length;
        if (flowCount >= 5) return;
        const lastId = [...st.queue].reverse()[0]?.trackId ?? st.currentId;
        const seed = st.tracks[lastId] ?? st.tracks[st.currentId];
        if (!seed) return;
        const exclude = new Set<string>([st.currentId, ...st.queue.map((q) => q.trackId), ...st.history.slice(-30)]);
        const items = buildFlow(seed, {
          tracks: st.tracks, plays: st.plays, playlists: st.playlists, mode: st.settings.flowMode,
          playlistsSteer: st.settings.playlistsSteer, hideExplicit: st.settings.hideExplicit,
          allowYoutubeOnly: st.settings.allowYoutubeOnly, exclude,
          mood: st.flowMood ?? st.settings.startMood,
          moodWeight: st.flowMood ? 0.45 : 0.12,
        }, 8 - flowCount);
        set({ queue: [...st.queue, ...items] });
      },

      recordCurrent: (reason) => {
        const st = get();
        if (!st.currentId || recordedInstance === playInstance) return;
        const t = st.tracks[st.currentId];
        const heard = listen.instance === playInstance ? listen.ms : 0;
        let ms = Math.max(st.positionMs, heard);
        if (t) ms = Math.min(ms, t.durationMs);
        recordedInstance = playInstance;
        // Already counted mid-song: just update how long it was listened to.
        if (earlyRecord && earlyRecord.instance === playInstance) {
          const ts = earlyRecord.ts;
          earlyRecord = null;
          set((s) => ({ plays: s.plays.map((p) => (p.ts === ts && p.trackId === st.currentId ? { ...p, ms_played: Math.round(Math.max(p.ms_played, ms)), reason_end: reason === 'ended' ? 'trackdone' : 'fwdbtn' } : p)) }));
          return;
        }
        if (ms < 1000) return;
        const nearEnd = !!t && t.durationMs - ms < 5000;
        const skipped = reason === 'ended' ? false : !nearEnd && ms < st.settings.countPlayAfterSec * 1000;
        get().recordPlay(st.currentId, ms, skipped);
      },

      playFromQueue: (index) => {
        const st = get();
        const item = st.queue[index];
        if (!item) return;
        get().playTrack(item.trackId, {
          playlistId: st.playingFromPlaylistId ?? undefined,
          queue: st.queue.slice(index + 1),
          reason: item.reason,
          keepMood: true,
          advancing: true,
        });
      },

      recordPlay: (trackId, msPlayed, skipped) => {
        const st = get();
        const t = st.tracks[trackId];
        // Short listens are kept as skips (so skip rate is right); Stats only counts a "stream" once it passes
        // the "count a play after" setting, but minutes always include them.
        if (!t || msPlayed < 1000) return;
        const play: Play = {
          ts: nowIso(), ms_played: Math.round(msPlayed),
          master_metadata_track_name: t.title, master_metadata_album_artist_name: t.artist,
          master_metadata_album_album_name: t.album, spotify_track_uri: t.spotifyUri ?? null,
          reason_end: skipped ? 'fwdbtn' : 'trackdone', skipped, shuffle: st.shuffle,
          source: t.sources[0], trackId, drift: true,
        };
        set({ plays: [...st.plays, play] });
      },

      toggleNav: () => set((s) => ({ navCollapsed: !s.navCollapsed })),
      setPanelOpen: (open) => set({ panelOpen: open }),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
    }),
    {
      name: STORE_NAME,
      storage: idbStorage as PersistStorage<Partial<DriftState>>,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<DriftState>;
        // Start from the current defaults so new settings appear and removed ones (gapless, compact,
        // reduceMotion) are dropped.
        const saved = (p.settings ?? {}) as Partial<Settings> & Record<string, unknown>;
        const settings = { ...defaultSettings };
        for (const k of Object.keys(defaultSettings) as (keyof Settings)[]) {
          if (k in saved && saved[k] !== undefined) (settings as Record<string, unknown>)[k] = saved[k];
        }
        return { ...current, ...p, settings };
      },
      partialize: (s) => ({
        tracks: s.tracks, playlists: s.playlists, plays: s.plays, playsEpoch: s.playsEpoch, usingSample: s.usingSample,
        volume: s.volume, shuffle: s.shuffle, repeat: s.repeat, navCollapsed: s.navCollapsed,
        panelOpen: s.panelOpen, settings: s.settings, history: s.history,
        currentId: s.currentId, queue: s.queue, playingFromPlaylistId: s.playingFromPlaylistId, currentReason: s.currentReason, flowMood: s.flowMood,
      }),
    },
  ),
);

// Keep several open Drift tabs in step: when one saves, the others pick up its listens.
if (typeof window !== 'undefined') {
  channel?.addEventListener('message', (e) => { if ((e.data as { type?: string })?.type === 'saved') void refreshPlaysFromDisk(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshPlaysFromDisk(); });
}

// Every second while playing: add to the listening clock, and count the play as soon as it passes the
// "count a play after" setting, so Stats updates mid-song (and survives closing the tab).
if (typeof window !== 'undefined') {
  window.setInterval(() => {
    const st = useDrift.getState();
    const now = performance.now();
    if (listen.instance !== playInstance) { listen.instance = playInstance; listen.ms = 0; listen.last = now; }
    if (st.isPlaying && st.currentId) listen.ms += Math.min(2000, now - listen.last);
    listen.last = now;
    const threshold = Math.max(1000, st.settings.countPlayAfterSec * 1000);
    if (st.isPlaying && st.currentId && listen.ms >= threshold && recordedInstance !== playInstance && earlyRecord?.instance !== playInstance) {
      const before = st.plays.length;
      st.recordPlay(st.currentId, listen.ms, false);
      const added = useDrift.getState().plays[before];
      if (added) earlyRecord = { instance: playInstance, ts: added.ts };
    }
  }, 1000);
}

// "Shuffle by default": start each browser session with shuffle matching the setting (once, so it never
// fights the shuffle button mid-session).
if (typeof window !== 'undefined') {
  const applyShuffleDefault = () => {
    try {
      if (sessionStorage.getItem('drift-shuffle-init')) return;
      sessionStorage.setItem('drift-shuffle-init', '1');
    } catch { /* storage unavailable */ }
    const st = useDrift.getState();
    if (st.settings.shuffleDefault && !st.shuffle) useDrift.setState({ shuffle: true });
  };
  if (useDrift.persist.hasHydrated()) applyShuffleDefault(); else useDrift.persist.onFinishHydration(applyShuffleDefault);
}

/** Convenience selectors */
export const useCurrentTrack = () => useDrift((s) => (s.currentId ? s.tracks[s.currentId] ?? null : null));
