import { supabase } from './supabase'
import { runDb } from './db'
import { appError, isQueueableError } from './errors'
import { enqueueMutation } from './offline/queue'
import {
  getCachedValue, isBrowserOffline, readThroughCache, removeCachedValue, setCachedValue,
} from './offline/readCache'
import {
  MUTATION_TYPES, type ModeStateDeletePayload, type ModeStateSavePayload,
} from './offline/mutationTypes'
import type { Json } from '../types/json'
import type { ModeId } from './modeIds'

// ─── Per-account mode state ──────────────────────────────────────────────────
// Owner-scoped JSON in `user_mode_state` (one row per user + mode). Writes go
// through versioned RPCs so a stale device copy reports a conflict instead of
// silently overwriting a newer write. Modes keep a local cache for offline/fast
// reads; these helpers are the server copy.

export const MAX_MODE_STATE_BYTES = 65_536
const CONFLICT_MESSAGE = 'Your saved mode data changed on another device. Reload it and try again.'

interface ModeStateRpcResult {
  status?: string
  revision?: number | null
  payload?: Json | null
  updated_at?: string | null
}

function isPlainObject(value: unknown): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function modeCacheKey(modeId: ModeId): string {
  return `mode:${modeId}`
}

function modeRevisionKey(modeId: ModeId): string {
  return `mode:${modeId}:revision`
}

export async function cachedModeRevision(userId: string, modeId: ModeId): Promise<number | null> {
  const revision = await getCachedValue<number>(userId, modeRevisionKey(modeId))
  return typeof revision === 'number' && Number.isFinite(revision) ? revision : null
}

export async function rememberModeRevision(userId: string, modeId: ModeId, revision: number | null): Promise<void> {
  if (revision === null) await removeCachedValue(userId, modeRevisionKey(modeId))
  else await setCachedValue(userId, modeRevisionKey(modeId), revision)
}

/** The saved payload for one mode, or null when nothing is stored yet. */
export async function loadModeState(userId: string, modeId: ModeId): Promise<Json | null> {
  const key = modeCacheKey(modeId)
  const payload = await readThroughCache<Json | null>(userId, key, async () => {
    type ModeStateRow = { payload: Json; revision: number | null }
    const row = await runDb<ModeStateRow | null>(
      async () => {
        const { data, error } = await supabase
          .from('user_mode_state')
          .select('payload, revision')
          .eq('user_id', userId)
          .eq('mode_id', modeId)
          .maybeSingle()
        return { data: (data as ModeStateRow | null) ?? null, error }
      },
      { fallback: 'Could not load your saved mode data.' },
    )
    await rememberModeRevision(userId, modeId, row ? Number(row.revision) : null)
    return isPlainObject(row?.payload) ? row.payload : null
  })
  return isPlainObject(payload) ? payload : null
}

/** Replaces one mode's payload for the user. Throws a safe error on failure. */
export async function saveModeState(userId: string, modeId: ModeId, payload: Json): Promise<void> {
  if (!isPlainObject(payload) || byteLength(JSON.stringify(payload)) > MAX_MODE_STATE_BYTES) {
    throw appError('validation', 'That mode data could not be saved because it is too large.')
  }
  const key = modeCacheKey(modeId)
  const queue = async (expectedRevision: number | null) => {
    const data: ModeStateSavePayload = { modeId, payload, expectedRevision }
    await enqueueMutation(userId, MUTATION_TYPES.modeStateSave, data)
    await setCachedValue(userId, key, payload)
  }
  const expectedRevision = await cachedModeRevision(userId, modeId)
  if (isBrowserOffline()) {
    await queue(expectedRevision)
    return
  }
  try {
    const result = await runDb<ModeStateRpcResult>(
      async () => {
        const { data, error } = await supabase.rpc('save_user_mode_state', {
          p_mode_id: modeId,
          p_payload: payload,
          p_expected_revision: expectedRevision,
        })
        return { data: (data as ModeStateRpcResult | null) ?? {}, error }
      },
      { fallback: 'Could not save your mode data.' },
    )
    if (result.status === 'conflict') {
      await rememberModeRevision(userId, modeId, typeof result.revision === 'number' ? result.revision : null)
      throw appError('conflict', CONFLICT_MESSAGE)
    }
    if (typeof result.revision === 'number') await rememberModeRevision(userId, modeId, result.revision)
    await setCachedValue(userId, key, payload)
  } catch (error) {
    if (isQueueableError(error)) {
      await queue(expectedRevision)
      return
    }
    throw error
  }
}

/** Removes one mode's saved payload for the user (other modes are untouched). */
export async function deleteModeState(userId: string, modeId: ModeId): Promise<void> {
  const key = modeCacheKey(modeId)
  const queue = async (expectedRevision: number | null) => {
    const data: ModeStateDeletePayload = { modeId, expectedRevision }
    await enqueueMutation(userId, MUTATION_TYPES.modeStateDelete, data)
    await setCachedValue<Json | null>(userId, key, null)
  }
  const expectedRevision = await cachedModeRevision(userId, modeId)
  if (isBrowserOffline()) {
    await queue(expectedRevision)
    return
  }
  try {
    const result = await runDb<ModeStateRpcResult>(
      async () => {
        const { data, error } = await supabase.rpc('delete_user_mode_state', {
          p_mode_id: modeId,
          p_expected_revision: expectedRevision,
        })
        return { data: (data as ModeStateRpcResult | null) ?? {}, error }
      },
      { fallback: 'Could not delete your saved mode data.' },
    )
    if (result.status === 'conflict') {
      await rememberModeRevision(userId, modeId, typeof result.revision === 'number' ? result.revision : null)
      throw appError('conflict', CONFLICT_MESSAGE)
    }
    await rememberModeRevision(userId, modeId, null)
    await setCachedValue<Json | null>(userId, key, null)
  } catch (error) {
    if (isQueueableError(error)) {
      await queue(expectedRevision)
      return
    }
    throw error
  }
}
