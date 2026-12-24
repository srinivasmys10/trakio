import { useEffect } from 'react'
import { loadPreferredMode, readCachedMode, savePreferredMode, type ModeId } from '../lib/profileMode'
import { createStore, useStore } from '../hooks/useStore'

// ─── Saved default mode ──────────────────────────────────────────────────────
// Starts from the cached local value so the redirect can happen immediately,
// then reconciles with user_profiles.preferred_mode once per signed-in user.

interface PreferredState {
  owner: string | null
  mode: ModeId | null
}

const store = createStore<PreferredState>({ owner: null, mode: readCachedMode() })
// Bumped by every local change so a slower server read can never undo it.
let version = 0

export function usePreferredMode(owner: string | null): ModeId | null {
  const state = useStore(store)
  useEffect(() => {
    if (!owner || store.get().owner === owner) return
    store.set({ owner, mode: readCachedMode() })
    const started = version
    void loadPreferredMode()
      .then(mode => { if (store.get().owner === owner && version === started) store.set({ owner, mode }) })
      .catch(() => { /* keep the cached value; the default mode is a convenience */ })
  }, [owner])
  // Until this user's value is known, only trust the local cache (cleared on sign-out).
  return state.owner === owner ? state.mode : readCachedMode()
}

/** Saves the default mode (null clears it). Applies locally even if the request fails. */
export async function setPreferredMode(mode: ModeId | null): Promise<void> {
  version += 1
  store.set(current => ({ ...current, mode }))
  await savePreferredMode(mode)
}
