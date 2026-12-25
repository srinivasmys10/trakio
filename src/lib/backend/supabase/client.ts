import { createClient } from '@supabase/supabase-js'
import { fetchWithTimeout, DEFAULT_REQUEST_TIMEOUT_MS } from '../../http'

// ─── Supabase client ──────────────────────────────────────────────────────────
// The only file that imports the Supabase SDK directly. UI, hooks and domain
// modules talk to app-facing modules in `src/lib/*`; future backend swaps can
// replace this adapter without touching screens.

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env')
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  // Abort stalled requests instead of hanging the UI forever; data-layer
  // retries then run with backoff on timeout/network failures.
  global: {
    fetch: (input, init) => fetchWithTimeout(input, init, DEFAULT_REQUEST_TIMEOUT_MS),
  },
  auth: {
    // PKCE binds the OAuth callback to a verifier in this browser, preventing
    // login CSRF / session fixation via crafted token fragments.
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
})
