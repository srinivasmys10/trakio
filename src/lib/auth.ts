import { mapAuthCallbackError, mapAuthError } from './authErrors'
import { clearLocalUserData } from './localStore'
import { clearAccountLocalState } from './accountCleanup'
import { appError, toAppError } from './errors'
import { supabaseAuthGateway } from './backend/supabase/auth'
import type { BackendAuthUser } from './backend/auth'
import type { AuthUser } from '../types'

// ─── Shape helpers ────────────────────────────────────────────────────────────

export function toAuthUser(raw: BackendAuthUser): AuthUser {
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

  if (normalizedUsername) {
    // Preflight availability only; a race still fails safely on the unique index.
    const availability = await supabaseAuthGateway.isUsernameAvailable(normalizedUsername)
    if (availability.available === false) {
      throw new Error(mapAuthError({ code: '23505', message: 'duplicate key' }, 'signup'))
    }
  }

  const { user, hasSession, error } = await supabaseAuthGateway.signUp({
    email: email.trim().toLowerCase(),
    password,
    metadata: {
      ...(displayName ? { full_name: displayName } : {}),
      ...(normalizedUsername ? { username: normalizedUsername } : {}),
    },
  })
  if (error) throw new Error(mapAuthError(error, 'signup'))
  if (!user) throw new Error(mapAuthError(null, 'signup'))

  return { user: toAuthUser(user), needsEmailConfirmation: !hasSession }
}

// ─── Sign in with email + password ────────────────────────────────────────────
// Username sign-in was removed: resolving username → email required an
// unauthenticated read of user_profiles (PII exposure + enumeration oracle).

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const { user, error } = await supabaseAuthGateway.signInWithPassword(
    email.trim().toLowerCase(),
    password,
  )
  if (error) throw new Error(mapAuthError(error, 'signin'))
  if (!user) throw new Error(mapAuthError(null, 'signin'))
  return toAuthUser(user)
}

// ─── Sign in with Google ──────────────────────────────────────────────────────

export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabaseAuthGateway.signInWithOAuth('google', window.location.origin)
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
  const offlineUserId = cachedUserId ?? getStoredSessionUser()?.id ?? null
  let resultError: unknown = null
  try {
    const { error } = await supabaseAuthGateway.signOut()
    resultError = error
  } catch (e: unknown) {
    resultError = e
  } finally {
    // Always wipe the persisted auth session and device-local data even if the
    // network sign-out request fails, so the next account on a shared device
    // cannot see the previous user and the app does not rehydrate this one.
    supabaseAuthGateway.clearStoredSession()
    clearLocalUserData()
    cachedUserId = null
    try {
      await clearAccountLocalState(offlineUserId)
    } catch { /* best-effort cache cleanup */ }
  }
  if (resultError) throw new Error(mapAuthError(resultError, 'generic'))
}

// ─── Get current user ─────────────────────────────────────────────────────────

export async function getCurrentUser(): Promise<AuthUser | null> {
  const { user, error } = await supabaseAuthGateway.getUser()
  if (error) throw toAppError(error, 'Could not verify your session. Please sign in again.', 'auth')
  return user ? toAuthUser(user) : null
}

// ─── Session helpers (used by useAuth and future API adapters) ────────────────

export async function getSessionUser(): Promise<AuthUser | null> {
  const { session, error } = await supabaseAuthGateway.getSession()
  if (error) throw toAppError(error, 'Could not read your session. Please sign in again.', 'auth')
  return session?.user ? toAuthUser(session.user) : null
}

/** Current access token for future backend calls, or null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  const { session, error } = await supabaseAuthGateway.getSession()
  if (error) throw toAppError(error, 'Could not read your session. Please sign in again.', 'auth')
  return session?.accessToken || null
}

/** Bearer auth header for future backend calls; empty when signed out. */
export async function getAuthHeader(): Promise<Record<string, string>> {
  const token = await getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function subscribeAuthUser(cb: (user: AuthUser | null) => void): () => void {
  return supabaseAuthGateway.onAuthStateChange((session) => {
    cb(session?.user ? toAuthUser(session.user) : null)
  })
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
  const session = supabaseAuthGateway.getStoredSession()
  return session ? toAuthUser(session.user) : null
}

let cachedUserId: string | null = null
let inflightUserId: Promise<string> | null = null
let authListenerAttached = false

function ensureAuthListener(): void {
  if (authListenerAttached) return
  authListenerAttached = true
  supabaseAuthGateway.onAuthStateChange((session) => {
    cachedUserId = session?.user.id ?? null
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
    inflightUserId = supabaseAuthGateway.getSession()
      .then(({ session, error }) => {
        if (error) {
          throw toAppError(error, 'Could not verify your session. Please sign in again.', 'auth')
        }
        if (!session?.user) {
          throw appError('not-authenticated', 'Not authenticated')
        }
        cachedUserId = session.user.id
        return session.user.id
      })
      .finally(() => { inflightUserId = null })
  }
  return inflightUserId
}
