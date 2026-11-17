// Supabase client, created only when the project is configured in .env.local:
//   VITE_SUPABASE_URL=https://xxxx.supabase.co
//   VITE_SUPABASE_ANON_KEY=eyJ...   (the "anon public" key; safe in the browser thanks to Row Level Security)
// Without both, Drift runs local-only exactly as before.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

let client: SupabaseClient | null = null;

export function isAccountConfigured(): boolean {
  return URL_.length > 0 && KEY.length > 0;
}

/** The Supabase client, or null when accounts aren't configured. */
export function getSupabase(): SupabaseClient | null {
  if (!isAccountConfigured()) return null;
  if (!client) {
    client = createClient(URL_, KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'drift-account-auth' },
    });
  }
  return client;
}
