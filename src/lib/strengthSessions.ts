import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { appError, isConnectivityError } from './errors'
import { runDb } from './db'
import { rowToStrengthSession } from './mappers'
import { newMutationId } from './offline/queue'
import { isBrowserOffline } from './offline/readCache'
import { queueOfflineMutation } from './offline/sync'
import { MUTATION_TYPES, type StrengthSessionDeletePayload, type StrengthSessionSavePayload } from './offline/mutationTypes'
import { replayMutation } from './offline/replay'
import type { OfflineMutation } from './offline/queue'
import {
  getCachedStrengthSession, getCachedStrengthSessions, markStrengthSessionSynced,
  removeStrengthSessionFromCache, replaceStrengthSessionInCache, saveStrengthSessionToCache,
  setCachedStrengthSessions, sortStrengthSessions, strengthSessionCacheKey,
  STRENGTH_SESSIONS_CACHE_KEY, emitStrengthChanged,
} from './strengthCache'
import {
  sanitizeSession, validateStrengthSessionInput, newStrengthId, isUuidString,
} from './strengthModel'
import { notifyStrengthHealthSync } from './native/healthConnect'
import type { StrengthSession, StrengthSessionInput } from '../types'
import type { StrengthSessionRowWithChildren } from '../types/rows'

// ─── Strength sessions data layer (Phase 2A/2C) ───────────────────────────────
// Reads are network-first with an offline cache (`strength:sessions` and
// `strength:session:<uuid>`). Saves and deletes go through the security-definer
// RPCs when online, or queue an offline mutation with optimistic cache updates.
// A finished session is always validated and canonical before it is saved.

const PAGE_SIZE = 100
const MAX_PAGES = 50

export const STRENGTH_SESSION_SELECT = `
  id, user_id, client_mutation_id, name, notes, started_at, ended_at, duration_s,
  timezone, local_date, is_deload, source, source_uid, client_updated_at, created_at, updated_at,
  strength_session_exercises (
    id, user_id, session_id, exercise_id, exercise_name, position, notes, rest_s, created_at,
    strength_sets (
      id, user_id, session_exercise_id, position, reps, weight_kg, set_kind, rpe, rir,
      duration_s, distance_m, reps_left, reps_right, note, created_at
    )
  )
`

export function strengthSessionsCacheKey(): string {
  return STRENGTH_SESSIONS_CACHE_KEY
}

export function strengthSessionDetailCacheKey(id: string): string {
  return strengthSessionCacheKey(id)
}

export function newStrengthSessionId(): string {
  return newStrengthId()
}

async function fetchSessionPage(offset: number): Promise<StrengthSession[]> {
  const rows = await runDb<StrengthSessionRowWithChildren[]>(
    async () => {
      const { data, error } = await supabase
        .from('strength_sessions')
        .select(STRENGTH_SESSION_SELECT)
        .order('started_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)
      return { data: (data as unknown as StrengthSessionRowWithChildren[] | null) ?? [], error }
    },
    { fallback: 'Could not load your workouts. Please try again.' },
  )
  return (rows ?? []).map(rowToStrengthSession)
}

async function fetchAllSessions(): Promise<StrengthSession[]> {
  const sessions: StrengthSession[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await fetchSessionPage(page * PAGE_SIZE)
    sessions.push(...rows)
    if (rows.length < PAGE_SIZE) break
  }
  return sortStrengthSessions(sessions)
}

/** Loads all strength sessions, falling back to cached data when offline/unreachable. */
export async function loadStrengthSessions(): Promise<StrengthSession[]> {
  const userId = await getAuthUserId()
  const cached = await getCachedStrengthSessions(userId)
  if (isBrowserOffline() && cached !== null) return cached
  try {
    const fresh = await fetchAllSessions()
    const pending = (cached ?? []).filter(item => item.pending)
    const pendingIds = new Set(pending.map(item => item.id))
    const merged = sortStrengthSessions([
      ...fresh.filter(item => !pendingIds.has(item.id)),
      ...pending,
    ])
    await setCachedStrengthSessions(userId, merged)
    return merged
  } catch (error) {
    if (cached !== null && isConnectivityError(error)) return cached
    throw error
  }
}

async function fetchSessionById(userId: string, id: string): Promise<StrengthSession | null> {
  const row = await runDb<StrengthSessionRowWithChildren | null>(
    async () => {
      const { data, error } = await supabase
        .from('strength_sessions')
        .select(STRENGTH_SESSION_SELECT)
        .eq('id', id)
        .eq('user_id', userId)
        .maybeSingle()
      return { data: (data as unknown as StrengthSessionRowWithChildren | null) ?? null, error }
    },
    { fallback: 'Could not load that workout. Please try again.' },
  )
  return row ? rowToStrengthSession(row) : null
}

/** Loads one session by id from cache or server; pending local sessions are kept. */
export async function loadStrengthSession(id: string): Promise<StrengthSession | null> {
  if (!isUuidString(id)) return null
  const userId = await getAuthUserId()
  const cached = await getCachedStrengthSession(userId, id)
  if (isBrowserOffline() && cached) return cached
  try {
    const fresh = await fetchSessionById(userId, id)
    if (fresh) {
      await replaceStrengthSessionInCache(userId, fresh)
      return fresh
    }
    if (cached?.pending) return cached
    if (cached) await removeStrengthSessionFromCache(userId, id)
    return null
  } catch (error) {
    if (cached && isConnectivityError(error)) return cached
    if (cached?.pending) return cached
    throw error
  }
}

function queueMutation(userId: string, type: string, payload: unknown): Promise<OfflineMutation> {
  return queueOfflineMutation(userId, type, payload)
}

async function queueSessionSave(userId: string, input: StrengthSessionInput): Promise<StrengthSession> {
  const pending = await saveStrengthSessionToCache(userId, input, { pending: true })
  const payload: StrengthSessionSavePayload = { session: input }
  await queueMutation(userId, MUTATION_TYPES.strengthSessionSave, payload)
  return pending
}

/** Saves a finished/edited session. Offline writes optimistically enter history. */
export async function saveStrengthSession(input: StrengthSessionInput): Promise<StrengthSession> {
  const userId = await getAuthUserId()
  const sanitized = sanitizeSession(input)
  const validation = validateStrengthSessionInput(sanitized)
  if (validation) throw appError('validation', validation)
  if (!isUuidString(sanitized.id)) throw appError('validation', 'Session id is invalid.')

  if (isBrowserOffline()) {
    const pending = await queueSessionSave(userId, sanitized)
    notifyStrengthHealthSync({ kind: 'saved', sessionId: sanitized.id })
    return pending
  }

  const mutation: OfflineMutation = {
    id: newMutationId(),
    userId,
    type: MUTATION_TYPES.strengthSessionSave,
    payload: { session: sanitized } satisfies StrengthSessionSavePayload,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  }
  try {
    await replayMutation(userId, mutation)
    notifyStrengthHealthSync({ kind: 'saved', sessionId: sanitized.id })
    const cached = await getCachedStrengthSession(userId, sanitized.id)
    return cached ?? sanitized
  } catch (error) {
    if (isConnectivityError(error)) {
      const pending = await queueSessionSave(userId, sanitized)
      notifyStrengthHealthSync({ kind: 'saved', sessionId: sanitized.id })
      return pending
    }
    throw error
  }
}

/** Deletes a session; offline deletes queue after an optimistic cache removal. */
export async function deleteStrengthSession(id: string): Promise<void> {
  const userId = await getAuthUserId()
  if (!isUuidString(id)) throw appError('validation', 'Session id is invalid.')

  if (isBrowserOffline()) {
    await removeStrengthSessionFromCache(userId, id)
    const payload: StrengthSessionDeletePayload = { sessionId: id }
    await queueMutation(userId, MUTATION_TYPES.strengthSessionDelete, payload)
    notifyStrengthHealthSync({ kind: 'deleted', sessionId: id })
    return
  }

  const mutation: OfflineMutation = {
    id: newMutationId(),
    userId,
    type: MUTATION_TYPES.strengthSessionDelete,
    payload: { sessionId: id } satisfies StrengthSessionDeletePayload,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  }
  try {
    await replayMutation(userId, mutation)
    notifyStrengthHealthSync({ kind: 'deleted', sessionId: id })
  } catch (error) {
    if (isConnectivityError(error)) {
      await removeStrengthSessionFromCache(userId, id)
      const payload: StrengthSessionDeletePayload = { sessionId: id }
      await queueMutation(userId, MUTATION_TYPES.strengthSessionDelete, payload)
      notifyStrengthHealthSync({ kind: 'deleted', sessionId: id })
      return
    }
    // Permanent failure: refresh the cached copy so the user can retry.
    try {
      const fresh = await fetchSessionById(userId, id)
      if (fresh) await replaceStrengthSessionInCache(userId, fresh)
    } catch {
      /* best-effort refresh */
    }
    throw error
  }
}

/** Exports used by tests and preview helpers. */
export {
  getCachedStrengthSessions, getCachedStrengthSession, markStrengthSessionSynced,
  removeStrengthSessionFromCache, saveStrengthSessionToCache, emitStrengthChanged,
}
export type { StrengthSession, StrengthSessionInput }
