import { supabase } from './supabase'
import { runDb } from './db'
import { appError } from './errors'
import type { Json } from '../types/supabase'
import type { UserModeStateRow } from '../types/rows'
import type { ModeId } from './modeIds'

// ─── Per-account mode state ──────────────────────────────────────────────────
// Owner-scoped JSON in `user_mode_state` (one row per user + mode). Modes keep
// a local cache for offline/fast reads; these helpers are the server copy.

export const MAX_MODE_STATE_BYTES = 65_536

function isPlainObject(value: unknown): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/** The saved payload for one mode, or null when nothing is stored yet. */
export async function loadModeState(userId: string, modeId: ModeId): Promise<Json | null> {
  const row = await runDb<Pick<UserModeStateRow, 'payload'> | null>(
    async () => {
      const { data, error } = await supabase
        .from('user_mode_state')
        .select('payload')
        .eq('user_id', userId)
        .eq('mode_id', modeId)
        .maybeSingle()
      return { data: (data as Pick<UserModeStateRow, 'payload'> | null) ?? null, error }
    },
    { fallback: 'Could not load your saved mode data.' },
  )
  return isPlainObject(row?.payload) ? row.payload : null
}

/** Replaces one mode's payload for the user. Throws a safe error on failure. */
export async function saveModeState(userId: string, modeId: ModeId, payload: Json): Promise<void> {
  if (!isPlainObject(payload) || byteLength(JSON.stringify(payload)) > MAX_MODE_STATE_BYTES) {
    throw appError('validation', 'That mode data could not be saved because it is too large.')
  }
  await runDb<null>(
    async () => {
      const { error } = await supabase
        .from('user_mode_state')
        .upsert(
          {
            user_id: userId,
            mode_id: modeId,
            payload,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,mode_id' },
        )
      return { data: null, error }
    },
    { fallback: 'Could not save your mode data.' },
  )
}

/** Removes one mode's saved payload for the user (other modes are untouched). */
export async function deleteModeState(userId: string, modeId: ModeId): Promise<void> {
  await runDb<null>(
    async () => {
      const { error } = await supabase
        .from('user_mode_state')
        .delete()
        .eq('user_id', userId)
        .eq('mode_id', modeId)
      return { data: null, error }
    },
    { fallback: 'Could not delete your saved mode data.' },
  )
}
