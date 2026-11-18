// Import & Connect (chosen design B1 "Steps"). Everything here is optional.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDrift } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { SourceBadge, formatCount } from '../components/ui';
import { parseSpotifyExport, type ImportProgress, type ParsedPlaylist } from '../lib/spotifyImport';
import { importLocalFiles, pickFolderFiles, filesFromInput, supportsFolderPicker, type LocalFileProgress } from '../lib/localImport';
import { analyseAll } from '../lib/analyse';
import { getLocalFile } from '../lib/localFiles';
import type { Source } from '../types';
import { useSearchParams } from 'react-router-dom';
import { useSpotifyAuth, login, logout, isOnLocalhost } from '../lib/spotify/auth';
import { syncFromSpotify, artPatches, type SyncProgress } from '../lib/spotify/sync';
import { enrichLibrary, useEnrichStatus, hasLastfmKey } from '../lib/enrich';
import { disconnectPlayer, diagnose as diagnosePlayback, getStatus as getPlayerStatus, onStatus as onPlayerStatus, type PlayerStatus } from '../player/spotifyPlayer';

const SOURCE_NAME: Record<Source, string> = { spotify: 'Spotify', local: 'Local files', youtube: 'YouTube' };
const SOURCE_NOTE: Record<Source, string> = {
  spotify: 'Full songs in the player once Spotify is connected (Premium needed).',
  local: 'Songs you add from this computer. Best for Smart Flow sound matching.',
  youtube: 'Matched by title and artist. Plays in a small visible video panel once enabled.',
};

function Step({ n, title, children, last }: { n: number; title: string; children: React.ReactNode; last?: boolean }) {
  return (
    <section aria-labelledby={`step-${n}`} style={{ display: 'flex', gap: 32, padding: '32px 0', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <div aria-hidden className="head" style={{ fontSize: 40, fontWeight: 700, lineHeight: 1, color: 'var(--accent)', width: 56, flex: 'none' }}>{n}</div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 id={`step-${n}`} style={{ fontSize: 18 }}>{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ height: 6, background: 'var(--track)', borderRadius: 3, overflow: 'hidden' }}>
      <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: 6, background: 'var(--accent)', borderRadius: 3, transition: 'width 200ms' }} />
    </div>
  );
}

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/* ---------- Step 1: accounts ---------- */
function StatusDot({ on }: { on: boolean }) {
  return <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: on ? 'var(--accent)' : 'var(--border-strong)' }} />;
}

const STATUS_TEXT: Record<PlayerStatus, string> = {
  idle: 'Player not started yet', 'loading-script': 'Loading Spotify player…', connecting: 'Connecting to Spotify…', ready: 'Player ready: "Drift" is a Spotify device', error: 'Player failed to start',
};

function PlaybackCheck() {
  const [st, setSt] = useState<PlayerStatus>(getPlayerStatus());
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  useEffect(() => onPlayerStatus(setSt), []);
  return (
    <div style={{ marginTop: 10, fontSize: 12 }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <span className="row muted" style={{ gap: 6 }}><StatusDot on={st === 'ready'} /> {STATUS_TEXT[st]}</span>
        <button type="button" className="pill sm" disabled={running} onClick={async () => { setRunning(true); setLog(await diagnosePlayback()); setRunning(false); }}>
          {running ? 'Testing…' : 'Test playback'}
        </button>
      </div>
      {log.length > 0 && (
        <ol style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.6 }} className="muted" aria-live="polite">
          {log.map((l, i) => <li key={i} style={{ color: l.startsWith('Stopped') ? 'var(--danger)' : undefined }}>{l}</li>)}
        </ol>
      )}
    </div>
  );
}

function SpotifyRow() {
  const auth = useSpotifyAuth();
  const [params] = useSearchParams();
  const [msg, setMsg] = useState<string | null>(params.get('spotify') === 'connected' ? 'Spotify connected. Sync your library to bring in your songs and playlists.' : null);
  const [syncing, setSyncing] = useState(false);
  const upsertTracks = useDrift((s) => s.upsertTracks);
  const importPlays = useDrift((s) => s.importPlays);
  const upsertPlaylists = useDrift((s) => s.upsertPlaylists);
  const addToPlaylist = useDrift((s) => s.addToPlaylist);

  async function runSync() {
    setSyncing(true);
    try {
      const r = await syncFromSpotify((p: SyncProgress) => setMsg(p.message));
      const existing = useDrift.getState().tracks;
      upsertTracks(r.tracks.filter((t) => !existing[t.id]));
      upsertTracks(artPatches(r.tracks, existing));
      upsertPlaylists(r.playlists);
      r.likedTrackIds.forEach((id) => addToPlaylist('liked', id));
      const res = importPlays(r.plays);
      void enrichLibrary();
      setMsg(`Synced ${formatCount(r.tracks.length)} songs, ${r.playlists.length} playlists and ${res.added} recent plays.` +
        (r.skippedPlaylists.length ? ` Skipped ${r.skippedPlaylists.length} playlists Spotify wouldn't share.` : ''));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="list-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 280px', minWidth: 0 }}>
        <div className="row" style={{ gap: 10 }}>
          <span style={{ fontWeight: 600 }}>Spotify</span>
          <span className="row muted" style={{ gap: 6, fontSize: 12 }}>
            <StatusDot on={auth.connected} /> {auth.connected ? `Connected as ${auth.profile?.displayName ?? 'your account'}` : 'Not connected'}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.5 }}>
          Play full songs in Drift (Premium needed), and bring in your liked songs, playlists and recent plays.
          {auth.connected && auth.profile?.product && auth.profile.product !== 'premium' && <> Playback needs Premium; your library still syncs.</>}
        </div>
        {msg && <div className="muted" role="status" style={{ fontSize: 12, marginTop: 6 }}>{msg}</div>}
        {auth.connected && <PlaybackCheck />}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {!auth.configured ? (
          <span className="faint" style={{ fontSize: 11, maxWidth: 260, textAlign: 'right' }}>
            Add your Spotify Client ID to <code>.env.local</code> (see <code>.env.example</code>) and restart <code>npm run dev</code>.
          </span>
        ) : auth.connected ? (
          <>
            <button type="button" className="pill sm primary" onClick={() => void runSync()} disabled={syncing}>{syncing ? 'Syncing…' : 'Sync library'}</button>
            <button type="button" className="pill sm" onClick={() => { disconnectPlayer(); logout(); setMsg(null); }}>Disconnect</button>
          </>
        ) : (
          <button type="button" className="pill sm primary" onClick={() => void login()}>{isOnLocalhost() ? 'Switch to 127.0.0.1 and connect' : 'Connect Spotify'}</button>
        )}
      </div>
    </div>
  );
}

function SongAnalysis() {
  const st = useEnrichStatus();
  const tracks = useDrift((s) => s.tracks);
  const list = Object.values(tracks);
  const withSound = list.filter((t) => t.features?.energy != null).length;
  const withGenres = list.filter((t) => t.genres?.length).length;
  return (
    <div className="list-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 280px', minWidth: 0 }}>
        <div className="row" style={{ gap: 10 }}><span style={{ fontWeight: 600 }}>Song analysis</span>{st.running && <span className="muted" style={{ fontSize: 12 }}>Working…</span>}</div>
        <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.6 }}>
          Spotify no longer shares how songs sound, so Drift looks it up. This powers Smart Flow, mood tiles and the genre chart.
        </div>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          <li><strong>Sound</strong> (tempo, energy, mood) from ReccoBeats: {withSound} of {list.length} songs
            {st.phase === 'sound' && st.running && st.soundTotal > 0 && <span className="muted"> · checking {st.soundDone}/{st.soundTotal}</span>}
            {st.soundError && <div style={{ color: 'var(--danger)' }}>{st.soundError}</div>}
          </li>
          <li><strong>Genres</strong> from Last.fm: {hasLastfmKey() ? `${withGenres} of ${list.length} songs` : <span className="muted">add a Last.fm API key to .env.local (VITE_LASTFM_API_KEY) and restart</span>}
            {st.phase === 'genres' && st.running && st.genresTotal > 0 && <span className="muted"> · checking {st.genresDone}/{st.genresTotal}</span>}
            {st.genresError && <div style={{ color: 'var(--danger)' }}>{st.genresError}</div>}
          </li>
        </ul>
        <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>Only song IDs and names are sent. Each song is checked once.</div>
      </div>
      <button type="button" className="pill sm" disabled={st.running} onClick={() => void enrichLibrary({ retryFailed: true })}>{st.running ? 'Analysing…' : 'Analyse again'}</button>
    </div>
  );
}

function Accounts() {
  const rows = [
    { name: 'Last.fm', gives: 'Better similar-song suggestions and listening from other apps.', note: 'Coming soon — needs an API key' },
    { name: 'ListenBrainz', gives: 'Open-source alternative for tracking listens and finding similar music.', note: 'Coming soon' },
  ];
  return (
    <div>
      <SpotifyRow />
      <SongAnalysis />
      {rows.map((r) => (
        <div key={r.name} className="list-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <div className="row" style={{ gap: 10 }}>
              <span style={{ fontWeight: 600 }}>{r.name}</span>
              <span className="row muted" style={{ gap: 6, fontSize: 12 }}><StatusDot on={false} /> Not connected</span>
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.5 }}>{r.gives}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <button type="button" className="pill sm" disabled aria-describedby={`acc-${r.name}`} style={{ opacity: 0.5, cursor: 'not-allowed' }}>Connect</button>
            <span id={`acc-${r.name}`} className="faint" style={{ fontSize: 11 }}>{r.note}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Step 2: Spotify history ---------- */
interface HistoryResult { added: number; dupes: number; first: string | null; last: string | null; tracks: number; podcasts: number; files: number }

function SpotifyHistory({ onPlaylists }: { onPlaylists: (p: ParsedPlaylist[]) => void }) {
  const upsertTracks = useDrift((s) => s.upsertTracks);
  const importPlays = useDrift((s) => s.importPlays);
  const existingTracks = useDrift((s) => s.tracks);
  const totalPlays = useDrift((s) => s.plays.length);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<HistoryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await parseSpotifyExport(files, setProgress);
      if (!r.plays.length && !r.playlists.length) {
        setError('No listening history found. Look for files named Streaming_History_Audio_… (extended) or StreamingHistory… (account data).');
        return;
      }
      // Don't overwrite richer existing tracks (e.g. ones with local files / features): only add missing.
      upsertTracks(r.tracks.filter((t) => !existingTracks[t.id]));
      const { added, skippedDuplicates } = importPlays(r.plays);
      setResult({ added, dupes: skippedDuplicates, first: r.firstTs, last: r.lastTs, tracks: r.tracks.length, podcasts: r.podcastEntriesSkipped, files: r.filesUsed.length });
      onPlaylists(r.playlists);
    } catch (e) {
      setError(`Couldn't read that file: ${(e as Error).message}`);
    } finally {
      setBusy(false); setProgress(null);
    }
  };

  return (
    <>
      <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
        Powers your all-time stats. Files are read on this device and never uploaded.
        {totalPlays > 0 && <> You currently have <strong style={{ color: 'var(--text)' }}>{formatCount(totalPlays)}</strong> plays in Drift.</>}
      </div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void run(Array.from(e.dataTransfer.files)); }}
        style={{ padding: '32px 20px', border: `2px dashed ${drag ? 'var(--accent)' : 'var(--border-strong)'}`, background: drag ? 'var(--accent-soft)' : 'transparent', borderRadius: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
        <span style={{ color: 'var(--accent)' }}><Icon name="upload" size={30} /></span>
        <div style={{ fontWeight: 600 }}>Drop your Spotify data .zip or Streaming_History .json files</div>
        <button type="button" className="pill" onClick={() => inputRef.current?.click()} disabled={busy}>Choose files</button>
        <input ref={inputRef} type="file" accept=".zip,.json,application/zip,application/json" multiple hidden
          onChange={(e) => { void run(Array.from(e.target.files ?? [])); e.target.value = ''; }} aria-label="Choose Spotify export files" />
      </div>
      {busy && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
            <span>Reading {progress?.currentFile?.split('/').pop() ?? 'files'}…</span>
            <span className="muted">{formatCount(progress?.playsParsed ?? 0)} plays</span>
          </div>
          <Bar pct={progress && progress.filesTotal ? (progress.filesRead / progress.filesTotal) * 100 : 5} />
        </div>
      )}
      {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
      {result && (
        <div role="status" style={{ padding: '14px 0', borderTop: '1px solid var(--hairline)', borderBottom: '1px solid var(--hairline)', display: 'flex', flexWrap: 'wrap', gap: 28 }}>
          <div><div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{formatCount(result.added)}</div><div className="muted" style={{ fontSize: 12 }}>plays added</div></div>
          <div><div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{formatCount(result.dupes)}</div><div className="muted" style={{ fontSize: 12 }}>duplicates skipped</div></div>
          <div><div className="head" style={{ fontSize: 22, fontWeight: 700 }}>{formatCount(result.tracks)}</div><div className="muted" style={{ fontSize: 12 }}>different songs</div></div>
          <div style={{ alignSelf: 'flex-end' }} className="muted">
            <div style={{ fontSize: 13 }}>{fmtDate(result.first)} → {fmtDate(result.last)}</div>
            <div style={{ fontSize: 12 }}>{result.files} file{result.files === 1 ? '' : 's'} used{result.podcasts ? ` · ${formatCount(result.podcasts)} podcast entries skipped` : ''}</div>
          </div>
        </div>
      )}
      <details style={{ fontSize: 13 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 32 }}>How do I get this file?</summary>
        <ol style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.8, color: 'var(--text-muted)' }}>
          <li>Open your Spotify account page → Privacy → Request your data.</li>
          <li>Tick “Extended streaming history” (the basic package only covers about the last year).</li>
          <li>Spotify emails you when it's ready. It can take up to 30 days.</li>
          <li>Drop the zip here. No need to unzip it.</li>
        </ol>
      </details>
    </>
  );
}

/* ---------- Step 3: local music ---------- */
interface FileRow { name: string; state: LocalFileProgress['state'] | 'analysing' | 'analysed' | 'noanalysis'; trackId?: string }

function LocalMusic() {
  const upsertTracks = useDrift((s) => s.upsertTracks);
  const fallbackRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<FileRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (files: File[]) => {
    if (!files.length) { setError('No audio files found there (mp3, m4a, aac, flac, wav, ogg, opus).'); return; }
    setBusy(true); setError(null); setSummary(null);
    setRows(files.map((f) => ({ name: f.name, state: 'queued' })));
    try {
      const existing = useDrift.getState().tracks;
      const res = await importLocalFiles(files, existing, (i, p) => setRows((r) => r.map((x, j) => (j === i ? { ...x, state: p.state } : x))));
      const all = [...res.added, ...res.merged];
      upsertTracks(all);
      // map rows -> track ids
      const idByFile = new Map(all.map((t) => [t.localFileId!, t.id]));
      setRows((r) => r.map((x, i) => ({ ...x, trackId: idByFile.get(`local:${files[i].name}:${files[i].size}:${files[i].lastModified}`) })));
      // analyse tempo/energy
      const jobs = all.filter((t) => t.localFileId && getLocalFile(t.localFileId)).map((t) => ({ trackId: t.id, file: getLocalFile(t.localFileId!)! }));
      const features = await analyseAll(jobs, (i, state) => {
        const tid = jobs[i].trackId;
        setRows((r) => r.map((x) => (x.trackId === tid ? { ...x, state: state === 'analysing' ? 'analysing' : state === 'done' ? 'analysed' : 'noanalysis' } : x)));
      });
      const latest = useDrift.getState().tracks;
      upsertTracks(Object.entries(features).map(([id, f]) => ({ ...latest[id], features: { ...latest[id]?.features, ...f } })));
      setSummary(`${res.added.length} new song${res.added.length === 1 ? '' : 's'}, ${res.merged.length} matched to songs already in your library${res.failed.length ? `, ${res.failed.length} couldn't be read` : ''}.`);
    } catch (e) {
      setError(`Something went wrong: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const choose = async () => {
    if (supportsFolderPicker) {
      try {
        const files = await pickFolderFiles();
        if (files) await run(files);
      } catch (e) { setError(`Couldn't open that folder: ${(e as Error).message}`); }
    } else {
      fallbackRef.current?.click();
    }
  };

  const label: Record<FileRow['state'], string> = { queued: 'Queued', reading: 'Reading tags…', added: 'Added', merged: 'Matched', failed: "Couldn't read", analysing: 'Analysing…', analysed: 'Analysed', noanalysis: 'Added (no analysis)' };
  const pct: Record<FileRow['state'], number> = { queued: 0, reading: 25, added: 50, merged: 50, failed: 100, analysing: 75, analysed: 100, noanalysis: 100 };

  return (
    <>
      <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
        MP3, M4A, AAC, FLAC, WAV, OGG and Opus. Drift reads each song's tags and works out its tempo and energy for Smart Flow. Your files stay on this computer.
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <button type="button" className="pill primary" onClick={() => void choose()} disabled={busy}><Icon name="music" size={16} />{supportsFolderPicker ? 'Choose folder' : 'Choose files'}</button>
        {!supportsFolderPicker && (
          <input ref={fallbackRef} type="file" multiple hidden accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus"
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => { void run(filesFromInput(e.target.files)); e.target.value = ''; }} aria-label="Choose a music folder" />
        )}
        <span className="faint" style={{ fontSize: 12 }}>
          {supportsFolderPicker ? 'Chrome and Edge remember the folder, so next time it’s one click.' : 'In this browser you’ll re-select your folder each visit. Chrome or Edge can remember it.'}
        </span>
      </div>
      {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
      {rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 320, overflowY: 'auto', paddingRight: 4 }} aria-live="polite">
          {rows.map((r, i) => (
            <div key={`${r.name}-${i}`} className="row">
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                  <span className="truncate" style={{ fontWeight: 600 }}>{r.name}</span>
                  <span className="muted" style={{ flex: 'none', color: r.state === 'failed' ? 'var(--danger)' : undefined }}>{label[r.state]}</span>
                </div>
                <Bar pct={pct[r.state]} />
              </div>
            </div>
          ))}
        </div>
      )}
      {summary && <div role="status" style={{ fontSize: 13 }}>{summary}</div>}
    </>
  );
}

/* ---------- Step 4: playlists ---------- */
function Playlists({ found }: { found: ParsedPlaylist[] }) {
  const createPlaylist = useDrift((s) => s.createPlaylist);
  const allPlaylists = useDrift((s) => s.playlists);
  const existingNames = useMemo(() => new Set(allPlaylists.map((p) => p.name)), [allPlaylists]);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [done, setDone] = useState<string | null>(null);
  if (!found.length) {
    return <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>Playlists come from Spotify's “Account data” package (files named Playlist1.json). Drop that zip in step 2 and they'll show up here to pick from.</div>;
  }
  const isOn = (i: number) => checked[i] ?? !existingNames.has(found[i].name);
  const importSelected = () => {
    let n = 0;
    found.forEach((p, i) => {
      if (!isOn(i)) return;
      createPlaylist(p.name, p.trackIds, { origin: 'spotify', description: p.description });
      n++;
    });
    setDone(`${n} playlist${n === 1 ? '' : 's'} imported. They're in Your Library.`);
    setChecked(Object.fromEntries(found.map((_, i) => [i, false])));
  };
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 13 }}>{found.length} playlists found in your export</span>
        <label className="row" style={{ gap: 8, fontSize: 13, minHeight: 40 }}>
          <input type="checkbox" checked={found.every((_, i) => isOn(i))} onChange={(e) => setChecked(Object.fromEntries(found.map((_, i) => [i, e.target.checked])))} style={{ width: 18, height: 18 }} />
          Select all
        </label>
      </div>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {found.map((p, i) => (
          <label key={`${p.name}-${i}`} className="list-row" style={{ cursor: 'pointer', minHeight: 44 }}>
            <input type="checkbox" checked={isOn(i)} onChange={(e) => setChecked((c) => ({ ...c, [i]: e.target.checked }))} style={{ width: 18, height: 18 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="truncate" style={{ fontWeight: 600 }}>{p.name}</div>
              <div className="muted" style={{ fontSize: 12 }}>{p.trackIds.length} songs{existingNames.has(p.name) ? ' · already in your library' : ''}</div>
            </div>
          </label>
        ))}
      </div>
      <div className="row"><button type="button" className="pill primary" onClick={importSelected} disabled={!found.some((_, i) => isOn(i))}>Import selected playlists</button></div>
      {done && <div role="status" style={{ fontSize: 13 }}>{done}</div>}
    </>
  );
}

/* ---------- Step 5: playback order ---------- */
function PlaybackOrder() {
  const settings = useDrift((s) => s.settings);
  const setSettings = useDrift((s) => s.setSettings);
  const order = settings.sourceOrder;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = order.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setSettings({ sourceOrder: next });
  };
  return (
    <>
      <div className="muted" style={{ fontSize: 13 }}>When you press play, Drift tries these in order.</div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 0 }}>
        {order.map((src, i) => (
          <li key={src} className="list-row">
            <span className="head" style={{ width: 24, fontSize: 14, color: 'var(--text-muted)' }}>{i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}><span style={{ fontWeight: 600 }}>{SOURCE_NAME[src]}</span><SourceBadge source={src} /></div>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{SOURCE_NOTE[src]}</div>
            </div>
            <button type="button" className="icon-btn outline sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${SOURCE_NAME[src]} up`}>↑</button>
            <button type="button" className="icon-btn outline sm" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Move ${SOURCE_NAME[src]} down`}>↓</button>
            <label className="row" style={{ gap: 6, fontSize: 12, minHeight: 40 }}>
              <input type="checkbox" checked={settings.enabledSources[src]} onChange={(e) => setSettings({ enabledSources: { ...settings.enabledSources, [src]: e.target.checked } })} style={{ width: 18, height: 18 }} />
              <span className="sr-only">Use {SOURCE_NAME[src]}</span><span aria-hidden>{settings.enabledSources[src] ? 'On' : 'Off'}</span>
            </label>
          </li>
        ))}
      </ol>
      <div className="faint" style={{ fontSize: 12, lineHeight: 1.5 }}>People without Spotify Premium will hear songs through local files or YouTube.</div>
    </>
  );
}

export default function ImportPage() {
  const usingSample = useDrift((s) => s.usingSample);
  const loadSample = useDrift((s) => s.loadSample);
  const clearSample = useDrift((s) => s.clearSample);
  const [playlists, setPlaylists] = useState<ParsedPlaylist[]>([]);
  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <h1>Import &amp; Connect</h1>
      <div className="muted" style={{ marginTop: 8, fontSize: 14 }}>Everything here is optional. Drift works without any of it.</div>
      {usingSample ? (
        <div role="status" className="row" style={{ marginTop: 16, gap: 10, fontSize: 13, flexWrap: 'wrap' }}>
          <span>You're exploring sample data.</span>
          <button type="button" className="link" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            onClick={() => { if (window.confirm('Remove the sample data? Your own songs, playlists and listening stay.')) clearSample(); }}>Clear it</button>
        </div>
      ) : (
        <button type="button" className="link" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', marginTop: 16 }} onClick={loadSample}>
          Explore with sample data
        </button>
      )}
      <div style={{ marginTop: 8 }}>
        <Step n={1} title="Connect accounts"><Accounts /></Step>
        <Step n={2} title="Import your Spotify history"><SpotifyHistory onPlaylists={setPlaylists} /></Step>
        <Step n={3} title="Add local music"><LocalMusic /></Step>
        <Step n={4} title="Bring over playlists"><Playlists found={playlists} /></Step>
        <Step n={5} title="Playback order" last><PlaybackOrder /></Step>
      </div>
    </div>
  );
}
