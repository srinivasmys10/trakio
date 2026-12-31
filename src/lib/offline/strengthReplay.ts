import { supabase } from '../supabase'
import { runDb } from '../db'
import { appError } from '../errors'
import type { StrengthSession, StrengthSessionInput } from '../../types'
import type { StrengthSessionRowWithChildren } from '../../types/rows'
import type { StrengthSessionSavePayload, StrengthSessionDeletePayload } from './mutationTypes'
import {
  removeStrengthSessionFromCache, replaceStrengthSessionInCache, saveStrengthSessionToCache,
} from '../strengthCache'
import { rowToStrengthSession } from '../mappers'
import { newMutationId } from './queue'

// ─── Strength session replay handlers ────────────────────────────────────────
// Loaded on demand from replay.ts so the strength mapper/cache stay out of the
// initial app bundle until a queued strength mutation actually replays.

const STRENGTH_SESSION_SELECT = `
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


interface StrengthSessionRpcResult {
  status?: string
  id?: string
  updated_at?: string
}

function toStrengthSessionRpcPayload(session: StrengthSessionInput, mutationId: string): Record<string, unknown> {
  return {
    id: session.id,
    client_mutation_id: mutationId,
    name: session.name,
    notes: session.notes,
    started_at: session.startedAt,
    ended_at: session.endedAt,
    duration_s: session.durationSec,
    timezone: session.timezone,
    local_date: session.localDate,
    is_deload: session.isDeload,
    source: session.source,
    source_uid: session.sourceUid,
    client_updated_at: session.clientUpdatedAt,
    exercises: session.exercises.map(exercise => ({
      id: exercise.id,
      exercise_id: exercise.exerciseId,
      exercise_name: exercise.exerciseName,
      position: exercise.position,
      notes: exercise.notes,
      rest_s: exercise.restSec,
      sets: exercise.sets.map(set => ({
        id: set.id,
        position: set.position,
        reps: set.reps,
        weight_kg: set.weightKg,
        set_kind: set.setKind,
        rpe: set.rpe,
        rir: set.rir,
        duration_s: set.durationSec,
        distance_m: set.distanceM,
        reps_left: set.repsLeft,
        reps_right: set.repsRight,
        note: set.note,
      })),
    })),
  }
}

async function fetchStrengthSessionFromServer(userId: string, sessionId: string): Promise<StrengthSession | null> {
  const row = await runDb<StrengthSessionRowWithChildren | null>(
    async () => {
      const { data, error } = await supabase
        .from('strength_sessions')
        .select(STRENGTH_SESSION_SELECT)
        .eq('id', sessionId)
        .eq('user_id', userId)
        .maybeSingle()
      return { data: (data as unknown as StrengthSessionRowWithChildren | null) ?? null, error }
    },
    { fallback: 'Could not refresh that workout. Please try again.' },
  )
  return row ? rowToStrengthSession(row) : null
}

function emitStrengthNotice(userId: string, message: string): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('trakio:strength-notice', {
      detail: { userId, message },
    }))
  } catch {
    /* ignore */
  }
}

export async function applyStrengthSessionSave(userId: string, mutationId: string, payload: StrengthSessionSavePayload): Promise<void> {
  const session = payload.session
  const result = await runDb<StrengthSessionRpcResult | null>(
    async () => {
      const { data, error } = await supabase.rpc('save_strength_session', {
        p_session: toStrengthSessionRpcPayload(session, mutationId),
      })
      return { data: (data as StrengthSessionRpcResult | null) ?? null, error }
    },
    { fallback: 'Could not sync that workout. Please try again.' },
  )
  if (!result || typeof result !== 'object' || typeof result.status !== 'string') {
    throw appError('server', 'Could not sync that workout. Please try again.')
  }
  if (result.status === 'saved') {
    const synced: StrengthSession = {
      ...session,
      ...(typeof result.updated_at === 'string' ? { updatedAt: result.updated_at } : {}),
    }
    delete synced.pending
    await saveStrengthSessionToCache(userId, synced)
    return
  }
  if (result.status === 'stale') {
    // A newer write from another device won. Show the server copy and drop
    // this queued mutation instead of looping or overwriting it.
    const fresh = await fetchStrengthSessionFromServer(userId, session.id)
    if (fresh) await replaceStrengthSessionInCache(userId, fresh)
    else await removeStrengthSessionFromCache(userId, session.id)
    emitStrengthNotice(userId, 'A newer version of that workout was saved on another device. Showing the latest copy.')
    return
  }
  if (result.status === 'deleted') {
    await removeStrengthSessionFromCache(userId, session.id)
    return
  }
  if (result.status === 'duplicate') {
    // Another session with the same source_uid already exists. Drop the local
    // pending copy; the server copy is authoritative.
    await removeStrengthSessionFromCache(userId, session.id)
    emitStrengthNotice(userId, 'A workout with the same source id already exists and was not imported again.')
    return
  }
  if (result.status === 'conflict') {
    throw appError('conflict', 'That workout conflicts with a saved copy. Refresh your workouts and try again.')
  }
  throw appError('server', 'Could not sync that workout. Please try again.')
}

export interface StrengthRestoreOutcome {
  status: 'saved' | 'stale' | 'deleted' | 'duplicate' | 'conflict'
  persisted: boolean
}

/**
 * Restore one strength session from a validated backup.
 * In replace mode this uses restore_strength_session (which clears the
 * tombstone for the original id after ownership validation); in merge mode it
 * uses the normal save path and reports whether the row actually persisted.
 */
export async function restoreStrengthSessionFromBackup(
  userId: string,
  session: StrengthSessionInput,
  options: { replace: boolean },
): Promise<StrengthRestoreOutcome> {
  const mutationId = newMutationId()
  const rpc = options.replace ? 'restore_strength_session' : 'save_strength_session'
  const result = await runDb<StrengthSessionRpcResult | null>(
    async () => {
      const { data, error } = await supabase.rpc(rpc, {
        p_session: toStrengthSessionRpcPayload(session, mutationId),
      })
      return { data: (data as StrengthSessionRpcResult | null) ?? null, error }
    },
    { fallback: 'Could not restore that workout. Please try again.' },
  )
  if (!result || typeof result !== 'object' || typeof result.status !== 'string') {
    throw appError('server', 'Could not restore that workout. Please try again.')
  }
  if (result.status === 'saved') {
    const synced: StrengthSession = {
      ...session,
      ...(typeof result.updated_at === 'string' ? { updatedAt: result.updated_at } : {}),
    }
    delete synced.pending
    if (options.replace) {
      await saveStrengthSessionToCache(userId, synced)
    } else {
      await replaceStrengthSessionInCache(userId, synced)
    }
    return { status: 'saved', persisted: true }
  }
  if (result.status === 'stale' || result.status === 'deleted'
      || result.status === 'duplicate' || result.status === 'conflict') {
    return { status: result.status, persisted: false }
  }
  throw appError('server', 'Could not restore that workout. Please try again.')
}

export async function applyStrengthSessionDelete(userId: string, payload: StrengthSessionDeletePayload): Promise<void> {
  const result = await runDb<StrengthSessionRpcResult | null>(
    async () => {
      const { data, error } = await supabase.rpc('delete_strength_session', {
        p_session_id: payload.sessionId,
      })
      return { data: (data as StrengthSessionRpcResult | null) ?? null, error }
    },
    { fallback: 'Could not sync removing that workout. Please try again.' },
  )
  if (!result || typeof result !== 'object' || result.status !== 'deleted') {
    throw appError('server', 'Could not sync removing that workout. Please try again.')
  }
  await removeStrengthSessionFromCache(userId, payload.sessionId)
}

