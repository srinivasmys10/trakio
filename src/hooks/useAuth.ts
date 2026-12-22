import { useState, useEffect } from 'react'
import { getSessionUser, subscribeAuthUser } from '../lib/auth'
import type { AuthState, AuthUser } from '../types'

/**
 * Subscribes to Supabase Auth state changes.
 * All Supabase access lives in lib/auth.ts so the hook is a thin React layer.
 */
export function useAuth(): AuthState {
  const [user,    setUser]    = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState<boolean>(true)

  useEffect(() => {
    let active = true

    // 1. Existing session (handles page reloads and the PKCE redirect return)
    getSessionUser()
      .then((u) => { if (active) { setUser(u); setLoading(false) } })
      .catch(() => { if (active) { setUser(null); setLoading(false) } })

    // 2. Future auth transitions. onAuthStateChange also fires INITIAL_SESSION
    //    and token refreshes, so a failed initial check still resolves loading.
    const unsubscribe = subscribeAuthUser((u) => {
      if (!active) return
      setUser(u)
      setLoading(false)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return { user, loading }
}
