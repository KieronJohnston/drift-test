// In-app dialogs and toasts (replaces the browser's window.prompt / alert).
// Usage: const name = await promptText({ title: 'New playlist', placeholder: 'Playlist name' });
//        toast('Added to Late Nights');
// <DialogHost /> is mounted once in App.tsx.
import { useEffect, useRef, useState } from 'react';

interface PromptOpts { title: string; label?: string; placeholder?: string; initial?: string; confirmText?: string }
interface PromptReq extends PromptOpts { resolve: (v: string | null) => void }
interface Toast { id: number; text: string }

let showPrompt: ((r: PromptReq) => void) | null = null;
let pushToast: ((t: Toast) => void) | null = null;
let toastId = 0;

export function promptText(opts: PromptOpts): Promise<string | null> {
  return new Promise((resolve) => {
    if (!showPrompt) { resolve(window.prompt(opts.title, opts.initial ?? '')); return; }
    showPrompt({ ...opts, resolve });
  });
}

export function toast(text: string) {
  pushToast?.({ id: ++toastId, text });
}

export function DialogHost() {
  const [req, setReq] = useState<PromptReq | null>(null);
  const [value, setValue] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    showPrompt = (r) => { setValue(r.initial ?? ''); setReq(r); };
    pushToast = (t) => {
      setToasts((ts) => [...ts.slice(-2), t]);
      window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== t.id)), 2600);
    };
    return () => { showPrompt = null; pushToast = null; };
  }, []);
  useEffect(() => { if (req) window.setTimeout(() => inputRef.current?.focus(), 0); }, [req]);

  const close = (v: string | null) => { req?.resolve(v); setReq(null); };

  return (
    <>
      {req && (
        <div role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(null); }}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <form role="dialog" autoComplete="off" aria-modal="true" aria-labelledby="drift-dialog-title"
            onSubmit={(e) => { e.preventDefault(); if (value.trim()) close(value.trim()); }}
            onKeyDown={(e) => { if (e.key === 'Escape') close(null); }}
            style={{ width: 'min(420px, 100%)', background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 24px 64px rgba(0,0,0,0.45)' }}>
            <h2 id="drift-dialog-title" style={{ fontSize: 18 }}>{req.title}</h2>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }} className="muted">
              {req.label ?? 'Name'}
              <input ref={inputRef} className="input" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder={req.placeholder} maxLength={100} style={{ color: 'var(--text)' }} />
            </label>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="pill" onClick={() => close(null)}>Cancel</button>
              <button type="submit" className="pill primary" disabled={!value.trim()}>{req.confirmText ?? 'Create'}</button>
            </div>
          </form>
        </div>
      )}
      <div aria-live="polite" style={{ position: 'fixed', left: '50%', bottom: 96, transform: 'translateX(-50%)', zIndex: 1100, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', pointerEvents: 'none' }}>
        {toasts.map((t) => (
          <div key={t.id} role="status" style={{ background: 'var(--text)', color: 'var(--bg)', padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 600, boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}
