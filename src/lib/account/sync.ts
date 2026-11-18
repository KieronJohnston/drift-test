// Saves and restores Drift data for a signed-in account (Supabase).
//  - drift_state: one row per user { playlists, settings, tracks, version }
//  - drift_plays: listening history, uploaded in batches and de-duplicated by (user, ts, track, ms_played)
// Never synced: Spotify tokens, API keys, local music files (those stay on the device).
import { useEffect, useState } from 'react';
import { useDrift } from '../../store/useDrift';
import type { Play, Playlist, Settings, Track } from '../../types';
import { getSupabase } from './supabase';
import { getAccount, startAuth, subscribeAccount } from './auth';

const VERSION = 1;
const BATCH = 500;

export type SyncPhase = 'off' | 'idle' | 'needs-choice' | 'pulling' | 'pushing' | 'error' | 'offline';
export interface SyncStatus {
  phase: SyncPhase;
  lastSyncedAt: string | null;
  error: string | null;
  /** Shown while uploading/downloading history. */
  progress: string | null;
}

let status: SyncStatus = { phase: 'off', lastSyncedAt: null, error: null, progress: null };
const listeners = new Set<(s: SyncStatus) => void>();
function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}
export function getSyncStatus() { return status; }
export function useSyncStatus(): SyncStatus {
  const [s, setS] = useState(status);
  useEffect(() => { setS(status); listeners.add(setS); return () => { listeners.delete(setS); }; }, []);
  return s;
}

/* ---------- per-user sync bookkeeping (localStorage) ---------- */
interface Marker { lastPlayTs: string | null; lastSyncedAt: string | null }
const markerKey = (uid: string) => `drift-sync-${uid}`;
function readMarker(uid: string): Marker | null {
  try { const raw = localStorage.getItem(markerKey(uid)); return raw ? (JSON.parse(raw) as Marker) : null; } catch { return null; }
}
function writeMarker(uid: string, m: Marker) {
  try { localStorage.setItem(markerKey(uid), JSON.stringify(m)); } catch { /* storage full or blocked */ }
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/failed to fetch|network/i.test(msg)) return 'Offline: changes will sync when you\'re back online.';
  if (/relation .* does not exist|drift_state|drift_plays/i.test(msg)) return 'The account database tables are missing. Run supabase/schema.sql (see docs/ACCOUNTS.md).';
  return msg;
}

function hasLocalData(): boolean {
  const s = useDrift.getState();
  if (s.usingSample) return false;
  return Object.keys(s.tracks).length > 0 || s.plays.length > 0 || s.playlists.some((p) => p.id !== 'liked' || p.trackIds.length > 0);
}

// A play is identified by when it started and which song it was. (Not by length: a play is saved when it first
// counts, then its length grows as you keep listening.)
const playKey = (p: Play) => `${p.ts}|${p.trackId ?? p.master_metadata_track_name ?? ''}`;

/** Keep one copy of each play, with the longest listening time. */
function collapsePlays(plays: Play[]): Play[] {
  const best = new Map<string, Play>();
  for (const p of plays) {
    const k = playKey(p);
    const prev = best.get(k);
    if (!prev || p.ms_played > prev.ms_played) best.set(k, p);
  }
  return Array.from(best.values()).sort((a, b) => a.ts.localeCompare(b.ts));
}

/** A play that may still be growing (the song could still be playing) isn't uploaded yet. */
function stillGrowing(p: Play, now: number): boolean {
  const t = p.trackId ? useDrift.getState().tracks[p.trackId] : undefined;
  const window = (t?.durationMs ?? 15 * 60000) + 60000;
  return Date.parse(p.ts) + window > now;
}

/* ---------- push ---------- */

async function pushState(uid: string) {
  const sb = getSupabase()!;
  const s = useDrift.getState();
  const settings: Settings = { ...s.settings };
  const data = { version: VERSION, playlists: s.playlists, settings, tracks: s.tracks };
  const { error } = await sb.from('drift_state').upsert({ user_id: uid, data, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}

async function pushPlays(uid: string, since: string | null): Promise<string | null> {
  const sb = getSupabase()!;
  const now = Date.now();
  const all = useDrift.getState().plays.filter((p) => !since || p.ts > since);
  const cut = all.findIndex((p) => stillGrowing(p, now));
  const plays = cut === -1 ? all : all.slice(0, cut);
  let newest = since;
  for (let i = 0; i < plays.length; i += BATCH) {
    const chunk = plays.slice(i, i + BATCH);
    setStatus({ progress: plays.length > BATCH ? `Uploading listening history ${Math.min(i + BATCH, plays.length)} / ${plays.length}` : null });
    const rows = chunk.map((p) => ({
      user_id: uid,
      ts: p.ts,
      track_id: p.trackId ?? `${p.master_metadata_track_name ?? ''}|${p.master_metadata_album_artist_name ?? ''}`,
      ms_played: Math.round(p.ms_played),
      payload: p,
    }));
    const { error } = await sb.from('drift_plays').upsert(rows, { onConflict: 'user_id,ts,track_id,ms_played', ignoreDuplicates: true });
    if (error) throw error;
    const last = chunk[chunk.length - 1].ts;
    if (!newest || last > newest) newest = last;
  }
  setStatus({ progress: null });
  return newest;
}

/** Upload this device's playlists, settings, library and new listening history. */
export async function pushAll(): Promise<void> {
  const uid = getAccount().userId;
  if (!uid || !getSupabase()) return;
  if (useDrift.getState().usingSample) { setStatus({ phase: 'idle', error: 'Sample data isn\'t saved to your account. Clear it in Import & Connect first.' }); return; }
  setStatus({ phase: 'pushing', error: null });
  try {
    const m = readMarker(uid) ?? { lastPlayTs: null, lastSyncedAt: null };
    await pushState(uid);
    const newest = await pushPlays(uid, m.lastPlayTs);
    const now = new Date().toISOString();
    writeMarker(uid, { lastPlayTs: newest, lastSyncedAt: now });
    setStatus({ phase: 'idle', lastSyncedAt: now, error: null });
  } catch (e) {
    const msg = errText(e);
    setStatus({ phase: msg.startsWith('Offline') ? 'offline' : 'error', error: msg, progress: null });
  }
}

/* ---------- pull ---------- */

function mergePlaylists(local: Playlist[], remote: Playlist[]): Playlist[] {
  const byId = new Map(local.map((p) => [p.id, p]));
  for (const r of remote) {
    const l = byId.get(r.id);
    if (!l || (r.updatedAt ?? '') > (l.updatedAt ?? '')) byId.set(r.id, r);
  }
  return Array.from(byId.values());
}

async function pullPlays(uid: string): Promise<Play[]> {
  const sb = getSupabase()!;
  const out: Play[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    setStatus({ progress: from ? `Downloading listening history (${from}…)` : null });
    const { data, error } = await sb.from('drift_plays').select('payload').eq('user_id', uid).order('ts', { ascending: true }).range(from, from + page - 1);
    if (error) throw error;
    const rows = (data ?? []) as { payload: Play }[];
    out.push(...rows.map((r) => r.payload));
    if (rows.length < page) break;
  }
  setStatus({ progress: null });
  return out;
}

/** Download the account's data and merge it into this device. */
export async function pullAll(): Promise<void> {
  const uid = getAccount().userId;
  const sb = getSupabase();
  if (!uid || !sb) return;
  setStatus({ phase: 'pulling', error: null });
  try {
    const { data, error } = await sb.from('drift_state').select('data').eq('user_id', uid).maybeSingle();
    if (error) throw error;
    const remote = (data?.data ?? null) as { playlists?: Playlist[]; settings?: Partial<Settings>; tracks?: Record<string, Track> } | null;
    const store = useDrift.getState();
    if (remote) {
      if (remote.tracks) store.upsertTracks(Object.values(remote.tracks));
      if (remote.playlists) useDrift.setState((s) => ({ playlists: mergePlaylists(s.playlists, remote.playlists!) }));
      if (remote.settings) store.setSettings({ ...remote.settings, hasOnboarded: true });
    }
    const plays = await pullPlays(uid);
    if (plays.length) {
      const local = useDrift.getState().plays;
      const merged = collapsePlays([...local, ...plays]);
      if (merged.length !== local.length || merged.some((p, i) => p !== local[i])) useDrift.setState({ plays: merged });
    }
    const now = new Date().toISOString();
    const newestRemote = plays.length ? plays[plays.length - 1].ts : null;
    const m = readMarker(uid);
    writeMarker(uid, { lastPlayTs: m?.lastPlayTs && newestRemote && m.lastPlayTs > newestRemote ? m.lastPlayTs : newestRemote ?? m?.lastPlayTs ?? null, lastSyncedAt: now });
    setStatus({ phase: 'idle', lastSyncedAt: now, error: null });
  } catch (e) {
    const msg = errText(e);
    setStatus({ phase: msg.startsWith('Offline') ? 'offline' : 'error', error: msg, progress: null });
  }
}

/** Sync both ways now (pull, then push anything local that's new). */
export async function syncNow(): Promise<void> {
  await pullAll();
  if (status.phase !== 'error' && status.phase !== 'offline') await pushAll();
}

/**
 * First sign-in on a device that already has data: the user picks what happens.
 *  - 'upload':  keep this device's data, upload it, then merge in anything already in the account
 *  - 'replace': clear this device's library and use the account's data instead
 */
export async function resolveFirstSync(choice: 'upload' | 'replace'): Promise<void> {
  const uid = getAccount().userId;
  if (!uid) return;
  if (choice === 'replace') {
    const keepSettings = useDrift.getState().settings;
    useDrift.getState().clearEverything();
    useDrift.getState().setSettings({ ...keepSettings });
    writeMarker(uid, { lastPlayTs: null, lastSyncedAt: null });
    await pullAll();
  } else {
    writeMarker(uid, { lastPlayTs: null, lastSyncedAt: null });
    await pushAll();
    if (status.phase !== 'error' && status.phase !== 'offline') await pullAll();
  }
}

/* ---------- automatic sync ---------- */

let autoStarted = false;
let pushTimer: number | null = null;
let currentUid: string | null = null;

function schedulePush() {
  if (!currentUid || status.phase === 'needs-choice' || status.phase === 'pulling') return;
  if (pushTimer != null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => { pushTimer = null; void pushAll(); }, 5000);
}

async function onSignedIn(uid: string) {
  currentUid = uid;
  const marker = readMarker(uid);
  if (!marker && hasLocalData()) {
    // Never synced on this device for this account, and there's local data: ask first.
    setStatus({ phase: 'needs-choice', error: null, lastSyncedAt: null });
    return;
  }
  setStatus({ lastSyncedAt: marker?.lastSyncedAt ?? null });
  await pullAll();
  if (status.phase === 'idle') await pushAll();
}

/** Call once on app start. Does nothing until accounts are configured and someone signs in. */
export function startAutoSync() {
  if (autoStarted || !getSupabase()) return;
  autoStarted = true;
  startAuth();
  setStatus({ phase: 'idle' });

  let lastUid: string | null = null;
  subscribeAccount((a) => {
    if (!a.ready) return;
    if (a.userId && a.userId !== lastUid) { lastUid = a.userId; void onSignedIn(a.userId); }
    if (!a.userId && lastUid) { lastUid = null; currentUid = null; setStatus({ phase: 'idle', error: null, lastSyncedAt: null, progress: null }); }
  });
  const a = getAccount();
  if (a.ready && a.userId) { lastUid = a.userId; void onSignedIn(a.userId); }

  // Push ~5s after anything worth saving changes.
  let prev = useDrift.getState();
  useDrift.subscribe((s) => {
    if (s.playlists !== prev.playlists || s.plays.length !== prev.plays.length || s.settings !== prev.settings || s.tracks !== prev.tracks) schedulePush();
    prev = s;
  });
  window.addEventListener('online', () => { if (currentUid && status.phase === 'offline') void syncNow(); });
}
