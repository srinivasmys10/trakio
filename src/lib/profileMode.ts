import { isModeId, type ModeId } from './modeIds'
import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { LS_KEYS, readString, writeString } from './localStore'

// ─── Saved default mode ──────────────────────────────────────────────────────
// Stored on `user_profiles.preferred_mode` and mirrored in localStorage so the
// redirect into a mode can happen on the first render, before any request.


export { isModeId, type ModeId }

export function readCachedMode(): ModeId | null {
  const value = readString(LS_KEYS.preferredMode)
  return isModeId(value) ? value : null
}

function cacheMode(mode: ModeId | null): void {
  if (mode) writeString(LS_KEYS.preferredMode, mode)
  else {
    try { localStorage.removeItem(LS_KEYS.preferredMode) } catch { /* ignore */ }
  }
}

/** A default that was saved on this device but rejected by the server, if any. */
function readPendingMode(): ModeId | null {
  const value = readString(LS_KEYS.preferredModePending)
  return isModeId(value) ? value : null
}

function cachePendingMode(mode: ModeId | null): void {
  if (mode) writeString(LS_KEYS.preferredModePending, mode)
  else {
    try { localStorage.removeItem(LS_KEYS.preferredModePending) } catch { /* ignore */ }
  }
}

export async function loadPreferredMode(): Promise<ModeId | null> {
  // A pending local default wins until the server accepts (or is asked to clear)
  // it, so a mode that is only known locally still opens on reload.
  const pending = readPendingMode()
  if (pending) return pending
  const userId = await getAuthUserId()
  const row = await runDb<{ preferred_mode: string | null } | null>(
    async () => {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('preferred_mode')
        .eq('id', userId)
        .maybeSingle()
      return { data: (data as { preferred_mode: string | null } | null) ?? null, error }
    },
    { fallback: 'Could not load your default mode.' },
  )
  const mode = isModeId(row?.preferred_mode) ? row.preferred_mode : null
  cacheMode(mode)
  return mode
}

/**
 * Saves (or clears with null) the default mode. The local copy is updated first
 * so the choice still applies on this device if the request fails.
 */
export async function savePreferredMode(mode: ModeId | null): Promise<void> {
  cacheMode(mode)
  cachePendingMode(mode)
  const userId = await getAuthUserId()
  await runDb<null>(
    async () => {
      const { data, error } = await supabase
        .from('user_profiles')
        .update({ preferred_mode: mode })
        .eq('id', userId)
      return { data: data as null, error }
    },
    { fallback: 'Could not save your default mode. It is saved on this device only.' },
  )
  // Clear the local-only marker only if a newer choice has not replaced it.
  if (readPendingMode() === mode) cachePendingMode(null)
}
