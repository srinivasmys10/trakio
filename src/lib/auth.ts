import { supabase } from './supabase'
import { mapAuthCallbackError, mapAuthError } from './authErrors'
import { clearLocalUserData } from './localStore'
import { appError } from './errors'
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
  const { error } = await supabase.auth.signOut()
  clearLocalUserData()
  cachedUserId = null
  try {
    const { clearExerciseCache } = await import('./exerciseLibrary')
    clearExerciseCache()
    const { clearLastPerformedCache } = await import('./workoutPlan')
    clearLastPerformedCache()
  } catch { /* best-effort cache cleanup */ }
  if (error) throw new Error(mapAuthError(error, 'generic'))
}

// ─── Get current user ─────────────────────────────────────────────────────────

export async function getCurrentUser(): Promise<AuthUser | null> {
  const { data: { user } } = await supabase.auth.getUser()
  return user ? toAuthUser(user) : null
}

// ─── Session subscription helpers (used by useAuth) ──────────────────────────

export async function getSessionUser(): Promise<AuthUser | null> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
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
  if (cachedUserId) return cachedUserId
  ensureAuthListener()
  if (!inflightUserId) {
    inflightUserId = supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (!session?.user) throw appError('not-authenticated', 'Not authenticated')
        cachedUserId = session.user.id
        return session.user.id
      })
      .finally(() => { inflightUserId = null })
  }
  return inflightUserId
}
