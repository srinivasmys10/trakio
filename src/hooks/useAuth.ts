import { useState, useEffect } from 'react'
import { getSessionUser, getStoredSessionUser, subscribeAuthUser } from '../lib/auth'
import type { AuthState, AuthUser } from '../types'

/**
 * Subscribes to Supabase Auth state changes.
 * All Supabase access lives in lib/auth.ts so the hook is a thin React layer.
 *
 * On reloads the locally persisted session is hydrated synchronously so the
 * authenticated shell and its first data requests do not wait on Supabase's
 * async auth initialization. The async session read below still runs and
 * reconciles the user (or clears it if the session is no longer valid).
 */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(() => {
    const stored = getStoredSessionUser()
    return stored ? { user: stored, loading: false } : { user: null, loading: true }
  })

  useEffect(() => {
    let active = true

    const apply = (u: AuthUser | null) => {
      if (!active) return
      setState(prev => (prev.user?.id === u?.id && prev.loading === false ? prev : { user: u, loading: false }))
    }

    // 1. Existing session (handles page reloads and the PKCE redirect return)
    getSessionUser()
      .then(apply)
      .catch(() => apply(null))

    // 2. Future auth transitions. onAuthStateChange also fires INITIAL_SESSION
    //    and token refreshes, so a failed initial check still resolves loading.
    const unsubscribe = subscribeAuthUser(apply)

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return state
}
