import { supabase } from './supabase'
import { getAuthUserId, getStoredSessionUser } from './auth'
import { clearAccountLocalState } from './accountCleanup'
import { clearLocalUserData } from './localStore'
import { toAppError } from './errors'
import { supabaseAuthGateway } from './backend/supabase/auth'

// ─── In-app account deletion ─────────────────────────────────────────────────
// Calls the server-side `delete_my_account()` RPC (security definer, deletes
// only auth.uid()), then wipes every local copy of the account's data and the
// stored session so the device is immediately safe to hand over or reuse.

export async function deleteAccount(): Promise<void> {
  await getAuthUserId()
  const userId = getStoredSessionUser()?.id ?? null
  const { error } = await supabase.rpc('delete_my_account')
  if (error) throw toAppError(error, 'Could not delete your account. Please try again.')

  supabaseAuthGateway.clearStoredSession()
  clearLocalUserData()
  try {
    await clearAccountLocalState(userId)
  } catch {
    /* best-effort local cleanup after the server account is gone */
  }
}
