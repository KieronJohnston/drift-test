// Settings: overview tiles at the top, the selected category's controls below (design B4).
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDrift } from '../store/useDrift';
import { Icon } from '../components/Icon';
import { Slider } from '../components/ui';
import { toast } from '../components/Dialog';
import { useAccount, updateDisplayName } from '../lib/account/auth';
import { useSyncStatus } from '../lib/account/sync';
import { useSpotifyAuth } from '../lib/spotify/auth';
import { hasLastfmKey } from '../lib/enrich';
import { hasApiKey } from '../lib/youtube/match';
import { useDesign } from '../designs/DesignHost';
import { DESIGNS, designById, GALE_SPEED } from '../designs/registry';
import { requestTour } from '../components/Tour';
import type { WindQuality } from '../designs/types';
import type { AccentName, FlowMode, Settings, Source } from '../types';

type SectionId = 'account' | 'playback' | 'smartflow' | 'stats' | 'appearance' | 'testers' | 'data';

const ACCENTS: { id: AccentName; name: string; swatch: string }[] = [
  { id: 'blue', name: 'Soft Blue', swatch: '#8cb8ff' },
  { id: 'lavender', name: 'Lavender', swatch: '#b9a6ff' },
  { id: 'coral', name: 'Coral', swatch: '#ff8a73' },
  { id: 'amber', name: 'Amber', swatch: '#ffc163' },
  { id: 'rose', name: 'Rose', swatch: '#ff8fb8' },
  { id: 'ice', name: 'Ice', swatch: '#a8e6ff' },
  { id: 'silver', name: 'Silver', swatch: '#c9ccd3' },
  { id: 'white', name: 'White (light mode)', swatch: '#ffffff' },
];

type NormaliseLevel = 'quiet' | 'normal' | 'loud';
const NORMALISE_LEVELS: { id: NormaliseLevel; name: string }[] = [
  { id: 'quiet', name: 'Quiet' }, { id: 'normal', name: 'Normal' }, { id: 'loud', name: 'Loud' },
];

const SOURCE_NAME: Record<Source, string> = { spotify: 'Spotify', local: 'Local files', youtube: 'YouTube' };
const MODE_NAME: Record<FlowMode, string> = { balanced: 'Balanced', close: 'Stay close', explore: 'Explore' };

const timeZone = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown'; } catch { return 'Unknown'; }
})();

function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- small control rows ---------- */

function Row({ label, help, children, htmlFor }: { label: string; help?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, padding: '16px 0', borderBottom: '1px solid var(--hairline)', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 280px', minWidth: 0 }}>
        {htmlFor ? <label htmlFor={htmlFor} style={{ fontWeight: 600 }}>{label}</label> : <div style={{ fontWeight: 600 }}>{label}</div>}
        {help && <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.5 }}>{help}</div>}
      </div>
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>{children}</div>
    </div>
  );
}

function Toggle({ id, label, help, checked, onChange }: { id: string; label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label} help={help} htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 20, height: 20 }} />
    </Row>
  );
}

/* ---------- sections ---------- */


function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.round(h / 24)} days ago`;
}

function StatusDot({ on }: { on: boolean }) {
  return <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, flex: 'none', background: on ? 'var(--accent)' : 'var(--border-strong)' }} />;
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 16, padding: '10px 0', borderTop: '1px solid var(--hairline)', fontSize: 13, flexWrap: 'wrap' }}>
      <span className="muted" style={{ width: 120, flex: 'none' }}>{label}</span>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
    </div>
  );
}

function ProfileCard({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const account = useAccount();
  const sync = useSyncStatus();
  const spotify = useSpotifyAuth();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.displayName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const signedIn = !!account.session;

  // Prefill the display name from the Drift account the first time.
  useEffect(() => {
    if (signedIn && !s.displayName && account.displayName) set({ displayName: account.displayName });
  }, [signedIn, account.displayName, s.displayName, set]);

  const shownName = s.displayName || account.displayName || '';
  const initials = (shownName || account.email || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const startEdit = () => { setName(shownName); setError(null); setEditing(true); };
  const save = async () => {
    const n = name.trim();
    if (!n) { setError('Add a display name.'); return; }
    if (n.length > 40) { setError('Display name can be up to 40 characters.'); return; }
    setSaving(true);
    try {
      set({ displayName: n });
      if (signedIn) await updateDisplayName(n);
      setEditing(false);
      toast('Profile saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  let syncText: React.ReactNode = 'Not signed in';
  if (signedIn) {
    if (sync.phase === 'error' || sync.phase === 'offline') syncText = <span style={{ color: 'var(--danger)' }}>{sync.error ?? 'Sync problem'}</span>;
    else if (sync.phase === 'pushing' || sync.phase === 'pulling') syncText = 'Syncing…';
    else if (sync.phase === 'needs-choice') syncText = <Link to="/account" className="link">Choose how to sync ›</Link>;
    else syncText = sync.lastSyncedAt ? `Synced ${timeAgo(sync.lastSyncedAt)}` : 'Signed in';
  } else if (!account.configured) syncText = 'Accounts not set up';

  return (
    <section aria-label="Your profile" style={{ padding: '20px 0', borderBottom: '1px solid var(--hairline)' }}>
      <div className="row" style={{ gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div aria-hidden style={{ width: 64, height: 64, borderRadius: 999, background: 'var(--accent-soft)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-head)', fontWeight: 700, fontSize: 22, flex: 'none' }}>
          {initials}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="head" style={{ fontSize: 20, fontWeight: 700 }}>{shownName || 'No name yet'}</div>
        </div>
        {!editing && <button type="button" className="pill sm" onClick={startEdit}><Icon name="edit" size={14} /> Edit profile</button>}
      </div>

      {editing && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16, maxWidth: 420 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }} className="muted">
            Display name
            <input className="input" autoComplete="off" style={{ borderRadius: 12, color: 'var(--text)' }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
          <div className="row" style={{ gap: 8 }}>
            <button type="submit" className="pill primary sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            <button type="button" className="pill sm" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div style={{ marginTop: 16 }}>
        <DetailRow label="Email">{account.email ?? <>Not signed in · <Link to="/account" className="link">Sign in or create an account</Link></>}</DetailRow>
        <DetailRow label="Account sync">{syncText}</DetailRow>
        <DetailRow label="Spotify">
          {spotify.connected
            ? <>Connected as {spotify.profile?.displayName ?? 'your account'}{spotify.profile?.product ? ` · ${spotify.profile.product === 'premium' ? 'Premium' : 'Free'}` : ''}</>
            : 'Not connected'}
        </DetailRow>
      </div>
      <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>Your name shows on Home and Your Stats{signedIn ? ' and is saved to your Drift account' : ''}.</div>
    </section>
  );
}

function ConnectedAccounts() {
  const spotify = useSpotifyAuth();
  const rows: { name: string; on: boolean; text: string }[] = [
    { name: 'Spotify', on: spotify.connected, text: spotify.connected ? `Connected as ${spotify.profile?.displayName ?? 'your account'}` : spotify.configured ? 'Not connected' : 'Not set up' },
    { name: 'Last.fm', on: hasLastfmKey(), text: hasLastfmKey() ? 'Genres on' : 'Not set up' },
    { name: 'YouTube', on: hasApiKey(), text: hasApiKey() ? 'Automatic matching on' : 'Paste links only' },
  ];
  return (
    <div style={{ padding: '16px 0', borderBottom: '1px solid var(--hairline)' }}>
      <div style={{ fontWeight: 600 }}>Connected accounts</div>
      <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
        {rows.map((r) => (
          <li key={r.name} className="row" style={{ gap: 10, padding: '6px 0', fontSize: 13 }}>
            <StatusDot on={r.on} />
            <span style={{ width: 110, fontWeight: 600 }}>{r.name}</span>
            <span className="muted">{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccountSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  return (
    <div>
      <ProfileCard s={s} set={set} />
      <ConnectedAccounts />
      <div style={{ paddingTop: 16 }}><Link to="/import" className="link">Manage in Import &amp; Connect ›</Link></div>
    </div>
  );
}

function PlaybackSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const order = s.sourceOrder.filter((src) => s.enabledSources[src]).map((src) => SOURCE_NAME[src]).join(' → ') || 'No sources on';
  return (
    <div>
      <Row label="Playback source order" help="When you press play, Drift tries these in order.">
        <span style={{ fontSize: 13 }}>{order}</span>
        <Link to="/import" className="link">Change</Link>
      </Row>
      <Toggle id="set-shuffle" label="Shuffle by default" help="Start playlists shuffled." checked={s.shuffleDefault} onChange={(v) => set({ shuffleDefault: v })} />
      <Row label="Crossfade" htmlFor="set-xfade" help="Blend the end of one song into the next.">
        <Slider id="set-xfade" min={0} max={12} step={1} value={s.crossfadeSec} onChange={(v) => set({ crossfadeSec: v })} style={{ width: 160 }} />
        <span style={{ width: 32, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{s.crossfadeSec}s</span>
      </Row>
      <Toggle id="set-norm" label="Normalise volume" help="Evens out how loud songs are, then sets the overall level. Uses each song's loudness from Song analysis." checked={s.normalise} onChange={(v) => set({ normalise: v })} />
      {s.normalise && (
        <Row label="Level" help="How loud music plays once evened out.">
          <div role="radiogroup" aria-label="Normalise level" className="row" style={{ gap: 4, padding: 4, border: '1px solid var(--border)', borderRadius: 999 }}>
            {NORMALISE_LEVELS.map((l) => {
              const on = (s.normaliseLevel ?? 'normal') === l.id;
              return (
                <button key={l.id} type="button" role="radio" aria-checked={on} onClick={() => set({ normaliseLevel: l.id })}
                  style={{ minHeight: 34, padding: '0 14px', border: 'none', borderRadius: 999, cursor: 'pointer', fontSize: 13, fontWeight: on ? 600 : 400,
                    background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--accent-text)' : 'var(--text)' }}>
                  {l.name}
                </button>
              );
            })}
          </div>
        </Row>
      )}
    </div>
  );
}

function SmartFlowSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const steps = [
    ['Play anything', 'Start any song, from your library, a search or a mood.'],
    ['Drift listens along', 'It looks at tempo, energy, mood and genre, plus what you play and skip.'],
    ['Up next fills itself', 'Similar songs keep lining up. Adding songs to a playlist steers the flow towards them.'],
  ];
  return (
    <div>
      <div style={{ padding: '8px 0 20px', borderBottom: '1px solid var(--hairline)' }}>
        <div className="eyebrow">How it works</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, marginTop: 14 }}>
          {steps.map(([t, d], i) => (
            <div key={t} style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div className="head" style={{ fontSize: 24, color: 'var(--accent)' }}>{i + 1}</div>
              <div style={{ fontWeight: 600, marginTop: 6 }}>{t}</div>
              <div className="muted" style={{ fontSize: 13, lineHeight: 1.6, marginTop: 4 }}>{d}</div>
            </div>
          ))}
        </div>
      </div>
      <Toggle id="set-follow" label="Auto-follow" help="Keep Up next filling with similar songs." checked={s.autoFollow} onChange={(v) => set({ autoFollow: v })} />
      <Row label="Default mode" help="How adventurous Smart Flow is.">
        <div role="radiogroup" aria-label="Smart Flow mode" className="tabs">
          {(Object.keys(MODE_NAME) as FlowMode[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={s.flowMode === m} className={`pill sm ${s.flowMode === m ? 'active' : ''}`} onClick={() => set({ flowMode: m })}>{MODE_NAME[m]}</button>
          ))}
        </div>
      </Row>
      <Toggle id="set-steer" label="Songs added to playlists steer suggestions" checked={s.playlistsSteer} onChange={(v) => set({ playlistsSteer: v })} />
      <Toggle id="set-plfirst" label="Play playlist songs before Smart Flow" help="Songs in the playlist you're playing come first in Up next." checked={s.playlistFirst} onChange={(v) => set({ playlistFirst: v })} />
      <Toggle id="set-yt" label="Allow YouTube-only songs" help="Include songs that can only play from YouTube." checked={s.allowYoutubeOnly} onChange={(v) => set({ allowYoutubeOnly: v })} />
      <Toggle id="set-explicit" label="Hide explicit songs" checked={s.hideExplicit} onChange={(v) => set({ hideExplicit: v })} />
    </div>
  );
}

function StatsSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const plays = useDrift((st) => st.plays);
  const exportCsv = () => {
    const cols = ['ts', 'ms_played', 'master_metadata_track_name', 'master_metadata_album_artist_name', 'master_metadata_album_album_name', 'spotify_track_uri', 'reason_start', 'reason_end', 'shuffle', 'skipped', 'source'] as const;
    const esc = (v: unknown) => {
      const str = v == null ? '' : String(v);
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const lines = [cols.join(','), ...plays.map((p) => cols.map((c) => esc(p[c])).join(','))];
    download('drift-stats.csv', lines.join('\n'), 'text/csv');
  };
  return (
    <div>
      <Row label="Count a play after" htmlFor="set-count" help="Shorter listens are kept as skips, not plays.">
        <select id="set-count" className="input" style={{ width: 140, borderRadius: 12 }} value={s.countPlayAfterSec} onChange={(e) => set({ countPlayAfterSec: Number(e.target.value) })}>
          {[0, 10, 30, 60].map((n) => <option key={n} value={n}>{n === 0 ? 'Any length' : `${n} seconds`}</option>)}
        </select>
      </Row>
      <Row label="Time zone" help="Weeks run Monday to Sunday.">
        <span className="muted" style={{ fontSize: 13 }}>Uses your device's time zone · {timeZone}</span>
      </Row>
      <Row label="Spotify history" help="Bring in a new export to update your all-time stats.">
        <Link to="/import" className="pill sm">Re-import Spotify history</Link>
      </Row>
      <Row label="Export my stats" help={`${plays.length.toLocaleString()} plays recorded.`}>
        <button type="button" className="pill sm" onClick={exportCsv} disabled={!plays.length}>CSV</button>
        <button type="button" className="pill sm" onClick={() => download('drift-stats.json', JSON.stringify(plays, null, 2), 'application/json')} disabled={!plays.length}>JSON</button>
      </Row>
    </div>
  );
}

const QUALITIES: { id: WindQuality; name: string }[] = [
  { id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' },
];

/** Arrow-key roving focus for a radiogroup of buttons; applies the item as it moves. */
function rovingKey(e: React.KeyboardEvent, i: number, n: number, pick: (next: number) => void) {
  let next = -1;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
  if (e.key === 'Home') next = 0;
  if (e.key === 'End') next = n - 1;
  if (next >= 0) {
    e.preventDefault();
    pick(next);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  }
}

function DesignPicker() {
  const designId = useDesign((d) => d.id);
  const pick = (id: string) => useDesign.getState().set(id);
  return (
    <div style={{ padding: '18px 0', borderBottom: '1px solid var(--hairline)' }}>
      <div style={{ marginBottom: 14 }}>
        <div id="design-label" style={{ fontWeight: 600 }}>Design</div>
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Changes apply straight away, so you can try each one and switch back.</div>
      </div>
      <div role="radiogroup" aria-labelledby="design-label" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
        {DESIGNS.map((d, i) => {
          const on = d.id === designId;
          return (
            <button key={d.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
              onClick={() => pick(d.id)} onKeyDown={(e) => rovingKey(e, i, DESIGNS.length, (n) => pick(DESIGNS[n].id))}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minHeight: 72, padding: '12px 14px', borderRadius: 14, cursor: 'pointer', textAlign: 'left',
                border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: on ? 'var(--accent-soft)' : 'transparent', color: 'var(--text)' }}>
              <span className="row" style={{ gap: 8, width: '100%', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 14, fontWeight: on ? 700 : 600 }}>{d.name}</span>
                {on && <span className="faint" style={{ fontSize: 11 }}>current</span>}
              </span>
              <span className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>{d.tagline}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WindQualityRow() {
  const quality = useDesign((d) => d.quality);
  const pick = (q: WindQuality) => useDesign.getState().setQuality(q);
  return (
    <Row label="Wind quality" help="Lower this if pages feel laggy; Off hides the 3D background.">
      <div role="radiogroup" aria-label="Wind quality" className="row" style={{ gap: 4, padding: 4, border: '1px solid var(--border)', borderRadius: 999 }}>
        {QUALITIES.map((q, i) => {
          const on = quality === q.id;
          return (
            <button key={q.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
              onClick={() => pick(q.id)} onKeyDown={(e) => rovingKey(e, i, QUALITIES.length, (n) => pick(QUALITIES[n].id))}
              style={{ minHeight: 34, padding: '0 14px', border: 'none', borderRadius: 999, cursor: 'pointer', fontSize: 13, fontWeight: on ? 600 : 400,
                background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--accent-text)' : 'var(--text)' }}>
              {q.name}
            </button>
          );
        })}
      </div>
    </Row>
  );
}

/** Word for a Gale transition length. */
function speedWord(ms: number): string {
  return ms <= 550 ? 'Snappy' : ms <= 900 ? 'Balanced' : 'Dramatic';
}

function TransitionSpeedRow() {
  const speed = useDesign((d) => d.speedMs);
  const setSpeed = (ms: number) => useDesign.getState().setSpeed(ms);
  const navigate = useNavigate();
  const loc = useLocation();
  const atDefault = speed === GALE_SPEED.default;
  // Blow this page away to Home, then (after the transition has played) blow Home away and come back.
  const preview = () => {
    const back = loc.pathname + loc.search;
    navigate('/');
    // Only come back if the user is still on Home (they may have clicked elsewhere meanwhile).
    window.setTimeout(() => { if (window.location.pathname === '/') navigate(back); }, speed + 450);
  };
  return (
    <Row label="Page transition speed" htmlFor="set-gale-speed" help="How long the wind takes to blow one page away and the next one in.">
      <Slider id="set-gale-speed" min={GALE_SPEED.min} max={GALE_SPEED.max} step={GALE_SPEED.step} value={speed} onChange={setSpeed}
        aria-valuetext={`${speed} milliseconds, ${speedWord(speed)}`} style={{ width: 160 }} />
      <span style={{ minWidth: 118, fontVariantNumeric: 'tabular-nums', fontSize: 13 }}>
        <strong>{speed}ms</strong> <span className="muted">· {speedWord(speed)}</span>
      </span>
      <button type="button" className="pill sm" onClick={() => setSpeed(GALE_SPEED.default)} disabled={atDefault}
        title={`Back to ${GALE_SPEED.default}ms`}>Reset</button>
      <button type="button" className="pill sm" onClick={preview} title="Go to Home and back to feel the speed">Preview</button>
    </Row>
  );
}

function AppearanceSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const designId = useDesign((d) => d.id);
  const classic = designId === 'classic';
  const gale = designById(designId).theme === 'gale';
  return (
    <div>
      <DesignPicker />
      {gale && <TransitionSpeedRow />}
      {!classic && <WindQualityRow />}
      {classic
        ? <AccentPicker s={s} set={set} />
        : (
          <div style={{ padding: '18px 0', borderBottom: '1px solid var(--hairline)' }}>
            <div style={{ fontWeight: 600 }}>Accent colour</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Accent colours apply to the Classic design.</div>
          </div>
        )}
      <ReplayTourRow />
    </div>
  );
}

/** Goes to Home and runs the guided tour again (Tour.tsx starts it once Home is showing). */
function ReplayTourRow() {
  const navigate = useNavigate();
  return (
    <Row label="Guided tour" help="A quick walk around Drift: the menu, Smart Flow, lyrics, stats and settings.">
      <button type="button" className="pill sm" onClick={() => { requestTour(); navigate('/'); }}>Replay the tour</button>
    </Row>
  );
}

function AccentPicker({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const current = ACCENTS.find((a) => a.id === s.accent) ?? ACCENTS[0];
  const [pendingId, setPendingId] = useState<AccentName>(s.accent);
  useEffect(() => { setPendingId(s.accent); }, [s.accent]);
  const pending = ACCENTS.find((a) => a.id === pendingId) ?? current;
  const changed = pendingId !== s.accent;
  const light = pending.id === 'white';
  const previewAccent = light ? '#2f66d0' : pending.swatch;

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = ACCENTS.length;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    if (next >= 0) {
      e.preventDefault();
      setPendingId(ACCENTS[next].id);
      (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
    }
  };

  return (
    <div>
      <div style={{ padding: '18px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          <div>
            <div id="accent-label" style={{ fontWeight: 600 }}>Accent colour</div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Current: {current.name}. White switches Drift to a light theme.</div>
          </div>
        </div>
        <div role="radiogroup" aria-labelledby="accent-label" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8 }}>
          {ACCENTS.map((a, i) => {
            const on = a.id === pendingId;
            return (
              <button key={a.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
                onClick={() => setPendingId(a.id)} onKeyDown={(e) => onKey(e, i)}
                style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: '0 14px', borderRadius: 14, cursor: 'pointer', textAlign: 'left',
                  border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: on ? 'var(--accent-soft)' : 'transparent', color: 'var(--text)', fontSize: 14, fontWeight: on ? 600 : 400 }}>
                <span aria-hidden style={{ width: 22, height: 22, flex: 'none', borderRadius: 999, background: a.swatch, border: '1px solid var(--border-strong)' }} />
                <span className="truncate" style={{ flex: 1 }}>{a.name}</span>
                {a.id === s.accent && <span className="faint" style={{ fontSize: 11 }}>current</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div style={{ padding: '18px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div className="eyebrow" style={{ marginBottom: 12 }}>Preview{changed ? ' (not applied yet)' : ''}</div>
        <div className="row" style={{ gap: 18, flexWrap: 'wrap', padding: 16, borderRadius: 16, background: light ? '#ffffff' : 'var(--bg)', border: '1px solid var(--border)', color: light ? '#121317' : 'var(--text)' }}>
          <span aria-hidden style={{ width: 36, height: 36, borderRadius: 999, background: previewAccent }} />
          <span style={{ fontWeight: 600 }}>{pending.name}</span>
          <span aria-hidden style={{ minHeight: 40, padding: '0 16px', borderRadius: 999, background: previewAccent, color: light ? '#ffffff' : '#0e0f13', display: 'inline-flex', alignItems: 'center', fontSize: 13, fontWeight: 600 }}>▶ Play</span>
          <div aria-hidden style={{ width: 200, height: 4, borderRadius: 999, background: light ? '#dde0e5' : 'var(--track)' }}>
            <div style={{ width: '40%', height: 4, borderRadius: 999, background: previewAccent }} />
          </div>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          <button type="button" className="pill primary" disabled={!changed} onClick={() => set({ accent: pendingId })} style={{ opacity: changed ? 1 : 0.5 }}>Confirm</button>
          <button type="button" className="pill" disabled={!changed} onClick={() => setPendingId(s.accent)} style={{ opacity: changed ? 1 : 0.5 }}>Cancel</button>
          {!changed && <span className="muted" style={{ fontSize: 12 }}>Pick a colour, then confirm to apply it.</span>}
        </div>
      </div>
    </div>
  );
}

function TestersSection() {
  return (
    <div style={{ padding: '16px 0' }}>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.6, maxWidth: 560 }}>
        Inviting testers is coming once accounts are set up for sharing. For now, testers need adding to your Spotify developer app (up to 5).
      </p>
      <details style={{ marginTop: 14, fontSize: 13 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 32 }}>How to add testers</summary>
        <ol style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.8 }} className="muted">
          <li>Go to <a className="link" href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com/dashboard</a> and open your Drift app.</li>
          <li>Open <strong>User Management</strong>.</li>
          <li>Add each tester's name and the email address of their Spotify account (up to 5 people).</li>
          <li>They can then open Drift and connect Spotify. Without Premium they'll hear songs through YouTube or their own files.</li>
        </ol>
      </details>
    </div>
  );
}

function DataSection({ set }: { set: (p: Partial<Settings>) => void }) {
  const navigate = useNavigate();
  const tracks = useDrift((s) => s.tracks);
  const upsertTracks = useDrift((s) => s.upsertTracks);
  const clearImportedHistory = useDrift((s) => s.clearImportedHistory);
  const clearEverything = useDrift((s) => s.clearEverything);
  const plays = useDrift((s) => s.plays.length);
  const localWithFeatures = useMemo(() => Object.values(tracks).filter((t) => t.sources.includes('local') && t.features), [tracks]);
  return (
    <div>
      <Row label="Clear local file analysis" help={`Drift will re-analyse tempo and energy next time. ${localWithFeatures.length} local songs analysed.`}>
        <button type="button" className="pill sm" disabled={!localWithFeatures.length}
          onClick={() => upsertTracks(localWithFeatures.map((t) => ({ ...t, features: undefined })))}>Clear analysis</button>
      </Row>
      <Row label="Delete imported history" help={`${plays.toLocaleString()} plays. Your playlists and library stay.`}>
        <button type="button" className="pill sm danger" disabled={!plays}
          onClick={() => { if (window.confirm('Delete all listening history? This cannot be undone.')) clearImportedHistory(); }}>Delete history</button>
      </Row>
      <Row label="Reset everything" help="Removes your library, playlists and history from this browser.">
        <button type="button" className="pill sm danger"
          onClick={() => { if (window.confirm('Reset Drift? Your library, playlists and history will be removed from this browser.')) clearEverything(); }}>Reset Drift</button>
      </Row>
      <Row label="Show welcome again" help="Go through the first-time setup again.">
        <button type="button" className="pill sm" onClick={() => { set({ hasOnboarded: false }); navigate('/welcome'); }}>Show welcome</button>
      </Row>
    </div>
  );
}

/* ---------- page ---------- */

export default function SettingsPage() {
  const settings = useDrift((s) => s.settings);
  const setSettings = useDrift((s) => s.setSettings);
  const plays = useDrift((s) => s.plays.length);
  const [params, setParams] = useSearchParams();
  const ids: SectionId[] = ['account', 'playback', 'smartflow', 'stats', 'appearance', 'testers', 'data'];
  const raw = params.get('section') as SectionId | null;
  const section: SectionId = raw && ids.includes(raw) ? raw : 'smartflow';

  const accentName = ACCENTS.find((a) => a.id === settings.accent)?.name ?? 'Soft Blue';
  const designId = useDesign((d) => d.id);
  const designName = designById(designId).name;
  const galeSpeed = useDesign((d) => d.speedMs);
  const tiles: { id: SectionId; icon: string; title: string; summary: string }[] = [
    { id: 'account', icon: 'home', title: 'Account', summary: settings.displayName || 'Profile and connected accounts' },
    { id: 'playback', icon: 'play', title: 'Playback', summary: `${settings.sourceOrder.map((s) => SOURCE_NAME[s].split(' ')[0]).join(' → ')} · crossfade ${settings.crossfadeSec}s${settings.normalise ? ` · ${NORMALISE_LEVELS.find((l) => l.id === (settings.normaliseLevel ?? 'normal'))?.name.toLowerCase()} level` : ''}` },
    { id: 'smartflow', icon: 'similar', title: 'Smart Flow', summary: `${settings.autoFollow ? 'On' : 'Off'} · ${MODE_NAME[settings.flowMode]}` },
    { id: 'stats', icon: 'stats', title: 'Stats', summary: `Plays count after ${settings.countPlayAfterSec}s · device time zone` },
    { id: 'appearance', icon: 'settings', title: 'Appearance', summary: designId === 'classic' ? `${designName} · accent: ${accentName}` : designById(designId).theme === 'gale' ? `${designName} · ${galeSpeed}ms` : designName },
    { id: 'testers', icon: 'plus', title: 'Testers', summary: 'How to add testers' },
    { id: 'data', icon: 'import', title: 'Data', summary: `${plays.toLocaleString()} plays stored in this browser` },
  ];
  const current = tiles.find((t) => t.id === section)!;
  const select = (id: SectionId) => setParams((p) => { const n = new URLSearchParams(p); n.set('section', id); return n; }, { replace: true });

  return (
    <div className="page">
      <h1>Settings</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', marginTop: 28, borderTop: '1px solid var(--hairline)' }}>
        {tiles.map((t) => {
          const on = t.id === section;
          return (
            <button key={t.id} type="button" onClick={() => select(t.id)} aria-pressed={on}
              style={{ textAlign: 'left', padding: '18px 16px 18px 0', border: 'none', borderBottom: `2px solid ${on ? 'var(--accent)' : 'var(--hairline)'}`, background: 'transparent', cursor: 'pointer', display: 'flex', gap: 12, alignItems: 'flex-start', minWidth: 0 }}>
              <span style={{ color: on ? 'var(--accent)' : 'var(--text-muted)', marginTop: 2 }}><Icon name={t.icon} /></span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 600, color: on ? 'var(--accent)' : 'var(--text)' }}>{t.title}</span>
                <span className="muted truncate" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>{t.summary}</span>
              </span>
            </button>
          );
        })}
      </div>
      <section aria-label={current.title} style={{ marginTop: 32, maxWidth: 860 }}>
        <h2 style={{ marginBottom: 8 }}>{current.title}</h2>
        {section === 'account' && <AccountSection s={settings} set={setSettings} />}
        {section === 'playback' && <PlaybackSection s={settings} set={setSettings} />}
        {section === 'smartflow' && <SmartFlowSection s={settings} set={setSettings} />}
        {section === 'stats' && <StatsSection s={settings} set={setSettings} />}
        {section === 'appearance' && <AppearanceSection s={settings} set={setSettings} />}
        {section === 'testers' && <TestersSection />}
        {section === 'data' && <DataSection set={setSettings} />}
      </section>
    </div>
  );
}
