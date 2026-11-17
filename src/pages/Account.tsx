// Account: sign in / create account, profile and sync status. Works only when Supabase is configured.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAccount, signIn, signUp, signOut, sendPasswordReset, updateDisplayName } from '../lib/account/auth';
import { useSyncStatus, syncNow, resolveFirstSync } from '../lib/account/sync';
import { toast, promptText } from '../components/Dialog';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }} className="muted">{label}{children}</label>;
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'not yet';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  return new Date(iso).toLocaleString();
}

function NotConfigured() {
  return (
    <section className="section">
      <h2>Accounts aren't set up yet</h2>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.7, maxWidth: 620, marginTop: 8 }}>
        Drift is working on this device only. An account saves your playlists, listening history, library and settings online,
        so they follow you to any device. Setting it up takes about 10 minutes and is free.
      </p>
      <ol style={{ fontSize: 14, lineHeight: 1.9, paddingLeft: 20, marginTop: 12 }}>
        <li>Create a free project at supabase.com.</li>
        <li>Run <code>supabase/schema.sql</code> in the project's SQL Editor.</li>
        <li>Copy the Project URL and anon public key into <code>.env.local</code> as <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.</li>
        <li>Restart <code>npm run dev</code>.</li>
      </ol>
      <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>Full step-by-step guide: <code>docs/ACCOUNTS.md</code> in the project.</p>
    </section>
  );
}

function SignedOut() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      if (mode === 'in') await signIn(email.trim(), password);
      else {
        const r = await signUp(email.trim(), password, name);
        if (r === 'confirm-email') setNotice('Almost there: check your email and click the link to confirm your account, then sign in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    const addr = email.trim() || (await promptText({ title: 'Reset your password', label: 'Email', placeholder: 'you@example.com', confirmText: 'Send link' }));
    if (!addr) return;
    try { await sendPasswordReset(addr); setNotice(`If an account exists for ${addr}, a reset link is on its way.`); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }

  return (
    <section className="section" style={{ maxWidth: 440 }}>
      <div role="tablist" aria-label="Account" className="tabs" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" aria-selected={mode === 'in'} className={`pill sm ${mode === 'in' ? 'active' : ''}`} onClick={() => { setMode('in'); setError(null); }}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={`pill sm ${mode === 'up' ? 'active' : ''}`} onClick={() => { setMode('up'); setError(null); }}>Create account</button>
      </div>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {mode === 'up' && (
          <Field label="Display name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" maxLength={40} style={{ color: 'var(--text)' }} />
          </Field>
        )}
        <Field label="Email">
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" style={{ color: 'var(--text)' }} />
        </Field>
        <Field label="Password">
          <div style={{ position: 'relative' }}>
            <input className="input" type={show ? 'text' : 'password'} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'} style={{ color: 'var(--text)', paddingRight: 72 }} />
            <button type="button" className="pill sm" onClick={() => setShow((v) => !v)} aria-pressed={show}
              style={{ position: 'absolute', right: 6, top: 6, minHeight: 32 }}>{show ? 'Hide' : 'Show'}</button>
          </div>
        </Field>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
        {notice && <div role="status" className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>{notice}</div>}
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <button type="submit" className="pill primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
          {mode === 'in' && <button type="button" className="link" onClick={() => void forgot()} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>Forgot password?</button>}
        </div>
      </form>
    </section>
  );
}

function FirstSyncChoice() {
  const [busy, setBusy] = useState(false);
  const choose = async (c: 'upload' | 'replace') => { setBusy(true); await resolveFirstSync(c); setBusy(false); toast(c === 'upload' ? 'This device\'s data is saved to your account' : 'Loaded your account\'s data'); };
  return (
    <section className="section">
      <h2>This device already has music data</h2>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.7, maxWidth: 620, marginTop: 8 }}>
        What should happen to the playlists, history and library on this device?
      </p>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 16 }}>
        <button type="button" className="pill primary" disabled={busy} onClick={() => void choose('upload')}>Save this device's data to my account</button>
        <button type="button" className="pill" disabled={busy} onClick={() => void choose('replace')}>Replace it with my account's data</button>
      </div>
      <p className="faint" style={{ fontSize: 12, marginTop: 10 }}>Saving merges with anything already in your account. Replacing clears this device's library first.</p>
    </section>
  );
}

function SignedIn() {
  const acc = useAccount();
  const sync = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const syncing = sync.phase === 'pulling' || sync.phase === 'pushing';

  async function rename() {
    const n = await promptText({ title: 'Display name', label: 'Display name', initial: acc.displayName ?? '', confirmText: 'Save' });
    if (n == null) return;
    try { await updateDisplayName(n); toast('Display name updated'); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <>
      {sync.phase === 'needs-choice' && <FirstSyncChoice />}
      <section className="section">
        <div className="section-head"><h2>Profile</h2></div>
        <div className="list-row"><span className="muted" style={{ width: 120 }}>Display name</span><span style={{ flex: 1 }}>{acc.displayName ?? <span className="faint">Not set</span>}</span><button type="button" className="pill sm" onClick={() => void rename()}>Change</button></div>
        <div className="list-row"><span className="muted" style={{ width: 120 }}>Email</span><span style={{ flex: 1 }}>{acc.email}</span></div>
      </section>
      <section className="section">
        <div className="section-head"><h2>Sync</h2></div>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <span className="muted" role="status" style={{ fontSize: 13 }}>
            {syncing ? (sync.progress ?? (sync.phase === 'pulling' ? 'Downloading your data…' : 'Saving your data…')) : `Last synced ${timeAgo(sync.lastSyncedAt)}`}
          </span>
          <button type="button" className="pill sm" disabled={syncing || sync.phase === 'needs-choice'} onClick={() => void syncNow()}>{syncing ? 'Syncing…' : 'Sync now'}</button>
        </div>
        {sync.error && <div role="alert" style={{ color: sync.phase === 'offline' ? 'var(--text-muted)' : 'var(--danger)', fontSize: 13, marginTop: 8 }}>{sync.error}</div>}
        <ul style={{ fontSize: 13, lineHeight: 1.8, paddingLeft: 18, marginTop: 14 }}>
          <li><strong>Saved to your account:</strong> playlists, listening history and stats, your library and settings.</li>
          <li><strong>Not saved:</strong> your Spotify connection (connect it again on each device in <Link to="/import" className="link">Import &amp; Connect</Link>) and local music files, which stay on the device they were added on.</li>
        </ul>
      </section>
      <section className="section">
        <button type="button" className="pill" disabled={busy} onClick={async () => { setBusy(true); try { await signOut(); toast('Signed out'); } finally { setBusy(false); } }}>Sign out</button>
        <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>Signing out keeps this device's data; it just stops syncing.</p>
      </section>
    </>
  );
}

export default function AccountPage() {
  const acc = useAccount();
  return (
    <div className="page">
      <h1>Account</h1>
      <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>Save your Drift data and use it on any device</div>
      {!acc.configured ? <NotConfigured /> : !acc.ready ? <div className="section muted">Checking your account…</div> : acc.session ? <SignedIn /> : <SignedOut />}
    </div>
  );
}
