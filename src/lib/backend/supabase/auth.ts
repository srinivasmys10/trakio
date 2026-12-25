import { supabase, supabaseUrl } from '../../supabase'
import type {
  AuthGateway,
  BackendAuthSession,
  BackendAuthUser,
  SignUpAuthInput,
} from '../auth'

// ─── Supabase Auth adapter ────────────────────────────────────────────────────
// The only place that knows about Supabase Auth response shapes or its
// localStorage session key. The app-facing auth module maps these records to
// `AuthUser` and exposes the stable functions used by UI/hooks/data modules.

function toBackendUser(user: unknown): BackendAuthUser {
  return user as BackendAuthUser
}

function toBackendSession(
  session: { user?: unknown; access_token?: unknown } | null | undefined,
): BackendAuthSession | null {
  if (!session?.user) return null
  return {
    user: toBackendUser(session.user),
    accessToken: typeof session.access_token === 'string' ? session.access_token : '',
  }
}

function readStoredSession(): BackendAuthSession | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const key = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      user?: unknown
      expires_at?: unknown
      access_token?: unknown
      refresh_token?: unknown
    } | null
    if (!parsed || typeof parsed !== 'object') return null
    // Mirror the fields Supabase requires on a persisted session, rejecting
    // malformed or expired entries before trusting their user id.
    if (typeof parsed.access_token !== 'string' || !parsed.access_token) return null
    if (typeof parsed.refresh_token !== 'string' || !parsed.refresh_token) return null
    if (typeof parsed.expires_at !== 'number' || !Number.isFinite(parsed.expires_at)) return null
    if (parsed.expires_at * 1000 <= Date.now()) return null
    const user = parsed.user as Record<string, unknown> | undefined
    if (!user || typeof user !== 'object' || typeof user.id !== 'string' || !user.id) return null
    return {
      user: toBackendUser(user),
      accessToken: parsed.access_token,
    }
  } catch {
    return null
  }
}

export const supabaseAuthGateway: AuthGateway = {
  async signUp(input: SignUpAuthInput) {
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: input.metadata },
    })
    return {
      user: data.user ? toBackendUser(data.user) : null,
      hasSession: Boolean(data.session),
      error,
    }
  },

  async signInWithPassword(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    return { user: data.user ? toBackendUser(data.user) : null, error }
  },

  async signInWithOAuth(provider: string, redirectTo: string) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: provider as 'google',
      options: {
        redirectTo,
        // No `access_type: offline` / `prompt: consent`: avoids storing a
        // Google refresh token in the browser session when offline access
        // isn't needed.
      },
    })
    return { error }
  },

  async signOut() {
    const { error } = await supabase.auth.signOut()
    return { error }
  },

  async getUser() {
    const { data, error } = await supabase.auth.getUser()
    return { user: data.user ? toBackendUser(data.user) : null, error }
  },

  async getSession() {
    const { data, error } = await supabase.auth.getSession()
    return { session: toBackendSession(data.session), error }
  },

  onAuthStateChange(listener) {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      listener(toBackendSession(session))
    })
    return () => subscription.unsubscribe()
  },

  getStoredSession: readStoredSession,
}
