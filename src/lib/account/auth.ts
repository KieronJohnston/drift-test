// Email + password accounts via Supabase Auth.
// (Signing in with Spotify could be added later as a Supabase OAuth provider.)
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase, isAccountConfigured } from './supabase';

export interface AccountState {
  configured: boolean;
  ready: boolean; // initial session check finished
  session: Session | null;
  email: string | null;
  displayName: string | null;
  userId: string | null;
}

let state: AccountState = { configured: isAccountConfigured(), ready: !isAccountConfigured(), session: null, email: null, displayName: null, userId: null };
const listeners = new Set<(s: AccountState) => void>();
let started = false;

function fromSession(session: Session | null): AccountState {
  const meta = (session?.user.user_metadata ?? {}) as { display_name?: string };
  return {
    configured: true,
    ready: true,
    session,
    email: session?.user.email ?? null,
    displayName: meta.display_name ?? null,
    userId: session?.user.id ?? null,
  };
}

function emit(next: AccountState) {
  state = next;
  listeners.forEach((l) => l(state));
}

/** Start listening to auth changes (idempotent). */
export function startAuth() {
  if (started) return;
  started = true;
  const sb = getSupabase();
  if (!sb) return;
  void sb.auth.getSession().then(({ data }) => emit(fromSession(data.session)));
  sb.auth.onAuthStateChange((_event, session) => emit(fromSession(session)));
}

export function getAccount(): AccountState { return state; }

export function subscribeAccount(cb: (s: AccountState) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function useAccount(): AccountState {
  const [s, setS] = useState(state);
  useEffect(() => { startAuth(); setS(state); return subscribeAccount(setS); }, []);
  return s;
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login')) return 'That email and password don\'t match an account.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first. Check your inbox for the link.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'An account with this email already exists. Try signing in.';
  if (m.includes('password should be')) return 'Password is too short. Use at least 6 characters.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Couldn\'t reach the account service. Check your connection.';
  if (m.includes('rate limit')) return 'Too many attempts. Wait a minute and try again.';
  return message;
}

function need() {
  const sb = getSupabase();
  if (!sb) throw new Error('Accounts aren\'t set up yet.');
  return sb;
}

const redirectTo = () => `${window.location.origin}/account`;

/** Returns 'signed-in' or 'confirm-email' (when the project requires email confirmation). */
export async function signUp(email: string, password: string, displayName: string): Promise<'signed-in' | 'confirm-email'> {
  const { data, error } = await need().auth.signUp({
    email, password,
    options: { data: { display_name: displayName.trim() || null }, emailRedirectTo: redirectTo() },
  });
  if (error) throw new Error(friendly(error.message));
  return data.session ? 'signed-in' : 'confirm-email';
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await need().auth.signInWithPassword({ email, password });
  if (error) throw new Error(friendly(error.message));
}

export async function signOut(): Promise<void> {
  const { error } = await need().auth.signOut();
  if (error) throw new Error(friendly(error.message));
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await need().auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
  if (error) throw new Error(friendly(error.message));
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await need().auth.updateUser({ password });
  if (error) throw new Error(friendly(error.message));
}

export async function updateDisplayName(displayName: string): Promise<void> {
  const { error } = await need().auth.updateUser({ data: { display_name: displayName.trim() || null } });
  if (error) throw new Error(friendly(error.message));
}
