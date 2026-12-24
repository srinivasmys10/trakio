import { supabase, supabaseUrl } from './supabase'
import { mapAuthCallbackError, mapAuthError } from './authErrors'
import { clearLocalUserData } from './localStore'
import { appError, toAppError } from './errors'
import type { AuthUser } from '../types'
import type { User } from '@supabase/supabase-js'

// ─── Shape helpers ────────────────────────────────────────────────────────────

export function toAuthUser(raw: Pick<User, 'id' | 'email' | 'user_metadata' | 'app_metadata'>): AuthUser {
  const meta = (raw.user_metadata ?? {}) as Record<string, unknown>
  const appMeta = (raw.app_metadata ?? {}) as Record<string, unknown>
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
  return {
    id:        raw.id,
    email:     raw.email ?? undefined,
    name:      str(meta.full_name) ?? str(meta.name),
    avatarUrl: str(meta.avatar_url) ?? str(meta.picture),
    provider:  str(appMeta.provider) ?? 'email',
  }
}

// ─── Username rules ───────────────────────────────────────────────────────────

export const USERNAME_RE = /^[a-z0-9_]{3,30}$/

/** Lower-case and strip characters outside [a-z0-9_]. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30)
}

export function validateUsername(raw: string): string | null {
  const normalized = normalizeUsername(raw)
  if (!normalized) return 'Username is required'
  if (!USERNAME_RE.test(normalized)) return 'Username must be 3–30 characters: letters, numbers or _'
  return null
}

// ─── Sign up with email + username + password ─────────────────────────────────
// The `user_profiles` row is created server-side by the `on_auth_user_created`
// trigger (SECURITY DEFINER). The client never reads or writes profiles
// unauthenticated, so emails are never exposed and no check-then-insert race
// exists — uniqueness is enforced by a unique index on lower(username).

export async function signUpWithEmail(
  email:       string,
  password:    string,
  displayName?: string,
  username?:   string
): Promise<{ user: AuthUser; needsEmailConfirmation: boolean }> {
  let normalizedUsername: string | undefined
  if (username) {
    const usernameError = validateUsername(username)
    if (usernameError) throw new Error(usernameError)
    normalizedUsername = normalizeUsername(username)
  }

  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        ...(displayName ? { full_name: displayName } : {}),
        ...(normalizedUsername ? { username: normalizedUsername } : {}),
      },
    },
  })
  if (error) throw new Error(mapAuthError(error, 'signup'))
  if (!data.user) throw new Error(mapAuthError(null, 'signup'))

  const needsEmailConfirmation = !data.session
  return { user: toAuthUser(data.user), needsEmailConfirmation }
}

// ─── Sign in with email + password ────────────────────────────────────────────
// Username sign-in was removed: resolving username → email required an
// unauthenticated read of user_profiles (PII exposure + enumeration oracle).

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  })
  if (error) throw new Error(mapAuthError(error, 'signin'))
  if (!data.user) throw new Error(mapAuthError(null, 'signin'))
  return toAuthUser(data.user)
}

// ─── Sign in with Google ──────────────────────────────────────────────────────

export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      // No `access_type: offline` / `prompt: consent`: avoids storing a Google
      // refresh token in the browser session when offline access isn't needed.
    },
  })
  if (error) throw new Error(mapAuthError(error, 'google'))
}

// ─── OAuth callback errors ────────────────────────────────────────────────────

/** Read (?error=…&error_description=…) from a PKCE/OAuth callback, then strip it from the URL. */
export function takeAuthCallbackError(): string | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const message = mapAuthCallbackError(params.get('error'), params.get('error_description'))
  if (params.has('error')) {
    params.delete('error')
    params.delete('error_description')
    params.delete('error_code')
    const query = params.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`)
  }
  return message
}

// ─── Sign out ─────────────────────────────────────────────────────────────────
// Clears server session AND device-local user data so the next account on a
// shared device cannot see the previous user's progress or favourites.

export async function signOut(): Promise<void> {
  let resultError: unknown = null
  try {
    const { error } = await supabase.auth.signOut()
    resultError = error
  } catch (e: unknown) {
    resultError = e
  } finally {
    // Always wipe device-local data even if the network sign-out request fails,
    // so the next account on a shared device cannot see the previous user.
    clearLocalUserData()
    cachedUserId = null
    try {
      const { clearExerciseCache } = await import('./exerciseLibrary')
      clearExerciseCache()
      const { clearHiddenExercises } = await import('./hiddenExercises')
      clearHiddenExercises()
      const { clearLastPerformedCache, clearActivityCache } = await import('./workoutPlan')
      clearLastPerformedCache()
      clearActivityCache()
      const { clearWorkoutPlanCache } = await import('../hooks/useWorkoutPlan')
      clearWorkoutPlanCache()
      const { clearSavedSplitStore } = await import('../features/workout/splitStore')
      clearSavedSplitStore()
    } catch { /* best-effort cache cleanup */ }
  }
  if (resultError) throw new Error(mapAuthError(resultError, 'generic'))
}

// ─── Get current user ─────────────────────────────────────────────────────────

export async function getCurrentUser(): Promise<AuthUser | null> {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error) throw toAppError(error, 'Could not verify your session. Please sign in again.', 'auth')
  return user ? toAuthUser(user) : null
}

// ─── Session subscription helpers (used by useAuth) ──────────────────────────

export async function getSessionUser(): Promise<AuthUser | null> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw toAppError(error, 'Could not read your session. Please sign in again.', 'auth')
  return data.session?.user ? toAuthUser(data.session.user) : null
}

export function subscribeAuthUser(cb: (user: AuthUser | null) => void): () => void {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(session?.user ? toAuthUser(session.user) : null)
  })
  return () => subscription.unsubscribe()
}

// ─── Fast auth user id (local session, cached) ────────────────────────────────
// Uses the locally persisted session (no network round-trip) and keeps the id
// in sync with auth state changes, so data queries never call auth.getUser().

/**
 * Synchronously reads the persisted Supabase session from localStorage.
 * Supabase's own `getSession()` does the same local read but goes through an
 * async lock/initialization chain; reading it here lets the first authenticated
 * render and its data requests start immediately on reloads. Expired or
 * malformed entries fall through to the normal async auth flow.
 */
export function getStoredSessionUser(): AuthUser | null {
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
    return toAuthUser(user as unknown as Pick<User, 'id' | 'email' | 'user_metadata' | 'app_metadata'>)
  } catch {
    return null
  }
}

let cachedUserId: string | null = null
let inflightUserId: Promise<string> | null = null
let authListenerAttached = false

function ensureAuthListener(): void {
  if (authListenerAttached) return
  authListenerAttached = true
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedUserId = session?.user?.id ?? null
  })
}

export async function getAuthUserId(): Promise<string> {
  // Attach the listener before any early return so cached ids from the stored
  // session are still cleared/updated by subsequent auth transitions.
  ensureAuthListener()
  if (!cachedUserId) {
    const stored = getStoredSessionUser()
    if (stored) cachedUserId = stored.id
  }
  if (cachedUserId) return cachedUserId
  if (!inflightUserId) {
    inflightUserId = supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) {
          throw toAppError(error, 'Could not verify your session. Please sign in again.', 'auth')
        }
        if (!data.session?.user) {
          throw appError('not-authenticated', 'Not authenticated')
        }
        cachedUserId = data.session.user.id
        return data.session.user.id
      })
      .finally(() => { inflightUserId = null })
  }
  return inflightUserId
}
