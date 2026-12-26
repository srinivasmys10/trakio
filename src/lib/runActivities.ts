import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError, isConnectivityError } from './errors'
import { enqueueMutation } from './offline/queue'
import { getCachedValue, isBrowserOffline, setCachedValue } from './offline/readCache'
import { nextLocalId } from './offline/tempIds'
import {
  MUTATION_TYPES,
  type RunActivityDeletePayload, type RunActivitySavePayload, type RunActivityUpdatePayload,
} from './offline/mutationTypes'
import {
  clearLocalRunDeleted, deleteLocalRunActivity, evictRunStreams, getLocalRunActivity, getLocalRunStream,
  isLocalRunDeleted, listLocalRunActivities, listLocalRunDeleted, markLocalRunDeleted, putLocalRunActivity,
  putLocalRunStream, touchLocalRunStream,
  type LocalRunStream, type RunSyncState,
} from './offline/runActivityStore'
import { cacheLinkedFreeRun, patchCachedFreeRunNotes, removeCachedFreeRunByRef, type FreeRun } from './running'
import {
  RUN_ACTIVITY_COLUMNS, RUN_ACTIVITY_SPLIT_COLUMNS, activityTypeLabel, freeRunSummary, fromActivityRow, normaliseDetails,
  validateDetails, validateRunActivity,
  type ActivityType, type RunActivity, type RunActivityDetails,
} from './running/activityRecord'
import {
  StreamDecodeError, decodeActivityStream, encodeActivityStream,
  type ActivitySource, type ActivityStreamV1, type EncodedStream,
} from './running/streamCodec'

// ─── Rich run activities: offline-first save, load, edit, delete ─────────────
// PLAN.md §3.6 / milestone M2.
//
// Save: the activity and its compressed stream are written to this device
// first, the run appears in the cached run list straight away (as a free_runs
// summary with a local id), and one small mutation is queued. Replay reads the
// activity and stream back from local storage and calls the atomic
// `save_run_activity` RPC, which also creates the free_runs mirror; the local
// id is then mapped to the server id, so the existing run list, stats and XP
// work unchanged.
//
// Edits (title/notes/RPE) and deletes are queued the same way and are safe to
// replay. A delete is remembered locally until it syncs, and the server keeps
// a tombstone, so a delayed save from another device cannot bring a deleted
// run back. Measured values never change after saving.

export interface RunActivitySummary {
  id: string
  activityType: ActivityType
  title: string
  startedAt: string
  localDate: string
  distanceM: number
  movingS: number
  source: ActivitySource
  hasRoute: boolean
  /** Imports only: the file hash / provider record id, for duplicate checks. */
  sourceUid?: string
}

export interface RunActivityBackup {
  activity: RunActivity
  stream: EncodedStream | null
}

export type RunStreamResult =
  | { status: 'ready'; stream: ActivityStreamV1 }
  /** The activity has no stream (no route and no sensor data). */
  | { status: 'none' }
  /** Not downloaded and offline, or the stored data is unreadable. */
  | { status: 'unavailable'; reason: 'offline' | 'corrupt' }

export interface SaveRunActivityInput {
  activity: RunActivity
  stream: ActivityStreamV1 | null
}

export const RUN_ACTIVITY_INDEX_KEY = 'runActivities:index'
const INDEX_LIMIT = 1000
const SUMMARY_COLUMNS = 'id, activity_type, title, started_at, local_date, distance_m, moving_s, source, has_route, source_uid'

function toSummary(activity: RunActivity): RunActivitySummary {
  return {
    id: activity.id,
    activityType: activity.activityType,
    title: activity.title,
    startedAt: activity.startedAt,
    localDate: activity.localDate,
    distanceM: activity.distanceM,
    movingS: activity.movingS,
    source: activity.source,
    hasRoute: activity.hasRoute,
    ...(activity.sourceUid ? { sourceUid: activity.sourceUid } : {}),
  }
}

function summaryFromRow(row: Record<string, unknown>): RunActivitySummary | null {
  const { id, title, started_at: startedAt, local_date: localDate, distance_m: distanceM, moving_s: movingS, source } = row
  if (typeof id !== 'string' || typeof startedAt !== 'string' || typeof localDate !== 'string') return null
  if (typeof distanceM !== 'number' || !Number.isFinite(distanceM) || typeof movingS !== 'number' || !Number.isFinite(movingS)) return null
  if (source !== 'phone' && source !== 'health_connect' && source !== 'file_import') return null
  const startedMs = Date.parse(startedAt)
  if (!Number.isFinite(startedMs)) return null
  const datePart = localDate.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null
  const parsedDate = new Date(`${datePart}T00:00:00Z`)
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== datePart) return null
  const activityType: ActivityType = row.activity_type === 'walk' ? 'walk' : 'run'
  return {
    id,
    activityType,
    title: typeof title === 'string' && title ? title : activityTypeLabel(activityType),
    startedAt: new Date(startedMs).toISOString(),
    localDate: datePart,
    distanceM,
    movingS,
    source,
    hasRoute: row.has_route === true,
    ...(typeof row.source_uid === 'string' && row.source_uid ? { sourceUid: row.source_uid } : {}),
  }
}

/** Per-user serialization for run mutations so concurrent saves/edits can't race storage or temp ids. */
const runLocks = new Map<string, Promise<unknown>>()

function withRunLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = runLocks.get(userId) ?? Promise.resolve()
  const result = previous.then(fn, fn)
  const tail = result.then(() => undefined, () => undefined)
  runLocks.set(userId, tail)
  void tail.then(() => {
    if (runLocks.get(userId) === tail) runLocks.delete(userId)
  })
  return result
}

/** An edit timestamp strictly after the previous one, even if the device clock went backwards. */
function nextEditTime(previous: string): string {
  const prev = Date.parse(previous)
  return new Date(Math.max(Date.now(), Number.isFinite(prev) ? prev + 1 : 0)).toISOString()
}

async function storeStream(userId: string, activityId: string, encoded: EncodedStream, synced: boolean): Promise<void> {
  const record: LocalRunStream = { ...encoded, activityId, synced, lastAccessedAt: Date.now() }
  await putLocalRunStream(userId, record)
}

/** The run-list (free_runs) entry for a rich run, under the given id. */
export function linkedFreeRun(activity: RunActivity, id: number): FreeRun {
  const summary = freeRunSummary(activity)
  return {
    id, ref: activity.id, activityType: summary.activityType, date: summary.date,
    distanceM: summary.distanceM, durationS: summary.durationS, notes: summary.notes,
  }
}

/**
 * Stores the run on this device (with its local run-list id), shows it in the
 * cached run list and queues its upload.
 */
async function storeAndQueue(userId: string, activity: RunActivity, restore: boolean): Promise<void> {
  const localId = await nextLocalId(userId)
  await putLocalRunActivity(userId, { activity, syncState: 'pending', savedAt: Date.now(), freeRunLocalId: localId })
  await clearLocalRunDeleted(userId, activity.id)
  await cacheLinkedFreeRun(userId, linkedFreeRun(activity, localId))
  const payload: RunActivitySavePayload = { activityId: activity.id, freeRunLocalId: localId, restore }
  await enqueueMutation(userId, MUTATION_TYPES.runActivitySave, payload)
}

/**
 * Saves a finished (or imported) run on this device and queues it for sync.
 * Works offline. Saving the same id twice returns the run already saved.
 */
export async function saveRunActivity(input: SaveRunActivityInput): Promise<RunActivity> {
  const details = normaliseDetails(input.activity, activityTypeLabel(input.activity.activityType))
  const activity: RunActivity = { ...input.activity, ...details }
  const problem = validateRunActivity(activity)
  if (problem) throw appError('validation', problem)
  const userId = await getAuthUserId()

  return withRunLock(userId, async () => {
    const existing = await getLocalRunActivity(userId, activity.id)
    if (existing) return existing.activity

    // Local first: stream, then activity, then the queued upload.
    if (input.stream) {
      await storeStream(userId, activity.id, await encodeActivityStream(input.stream), false)
    }
    await storeAndQueue(userId, activity, false)
    await evictRunStreams(userId, undefined, activity.id)
    return activity
  })
}

async function fetchRemoteActivity(userId: string, activityId: string): Promise<RunActivity | null> {
  const row = await runDb<Record<string, unknown> | null>(
    async () => {
      const { data, error } = await supabase
        .from('run_activities')
        .select(RUN_ACTIVITY_COLUMNS)
        .eq('user_id', userId)
        .eq('id', activityId)
        .maybeSingle()
      return { data: (data as Record<string, unknown> | null) ?? null, error }
    },
    { fallback: 'Could not load that run. Please try again.' },
  )
  if (!row) return null
  const splits = await runDb<Record<string, unknown>[]>(
    async () => {
      const { data, error } = await supabase
        .from('run_activity_splits')
        .select(RUN_ACTIVITY_SPLIT_COLUMNS)
        .eq('user_id', userId)
        .eq('activity_id', activityId)
        .order('split_index', { ascending: true })
      return { data: (data as Record<string, unknown>[] | null) ?? [], error }
    },
    { fallback: 'Could not load that run. Please try again.' },
  )
  return fromActivityRow(row, splits ?? [])
}

/**
 * The full activity (with splits): from this device when saved or viewed here
 * before, otherwise downloaded and kept for offline use. Null when it does not
 * exist, was deleted, or is not on this device while offline.
 */
export async function loadRunActivity(activityId: string): Promise<RunActivity | null> {
  const userId = await getAuthUserId()
  if (await isLocalRunDeleted(userId, activityId)) return null
  const local = await getLocalRunActivity(userId, activityId)
  if (local) return local.activity
  if (isBrowserOffline()) return null
  try {
    const remote = await fetchRemoteActivity(userId, activityId)
    if (remote) await putLocalRunActivity(userId, { activity: remote, syncState: 'synced', savedAt: Date.now() })
    return remote
  } catch (error) {
    if (isConnectivityError(error)) return null
    throw error
  }
}

/** Whether the run is still waiting to upload ('pending'), uploaded ('synced'), or not on this device (null). */
export async function getRunActivitySyncState(activityId: string): Promise<RunSyncState | null> {
  const userId = await getAuthUserId()
  return (await getLocalRunActivity(userId, activityId))?.syncState ?? null
}

async function decodeLocal(stream: LocalRunStream): Promise<RunStreamResult> {
  try {
    return { status: 'ready', stream: await decodeActivityStream(stream.encoding, stream.data) }
  } catch (error) {
    if (error instanceof StreamDecodeError) return { status: 'unavailable', reason: 'corrupt' }
    throw error
  }
}

/** The run's sample stream (route, sensors), downloading and caching it when needed. */
export async function loadRunActivityStream(activityId: string): Promise<RunStreamResult> {
  const userId = await getAuthUserId()
  const local = await getLocalRunStream(userId, activityId)
  if (local) {
    await touchLocalRunStream(userId, activityId)
    return decodeLocal(local)
  }
  const record = await getLocalRunActivity(userId, activityId)
  if (record && record.syncState === 'pending') {
    // A pending run with route/sensor data should have had its stream stored
    // before the activity; if it is gone the local data is incomplete rather
    // than genuinely streamless.
    const expectsStream = record.activity.hasRoute || record.activity.avgHeartRateBpm !== null
      || record.activity.maxHeartRateBpm !== null || record.activity.avgCadenceSpm !== null
    return expectsStream ? { status: 'unavailable', reason: 'corrupt' } : { status: 'none' }
  }
  if (isBrowserOffline()) return { status: 'unavailable', reason: 'offline' }
  let row: Record<string, unknown> | null
  try {
    row = await runDb<Record<string, unknown> | null>(
      async () => {
        const { data, error } = await supabase
          .from('run_activity_streams')
          .select('encoding, data, sample_count, byte_size, sha256')
          .eq('user_id', userId)
          .eq('activity_id', activityId)
          .maybeSingle()
        return { data: (data as Record<string, unknown> | null) ?? null, error }
      },
      { fallback: 'Could not load the route for that run. Please try again.' },
    )
  } catch (error) {
    if (isConnectivityError(error)) return { status: 'unavailable', reason: 'offline' }
    throw error
  }
  if (!row) return { status: 'none' }
  const encoded: EncodedStream = {
    encoding: row.encoding === 'base64-json-v1' ? 'base64-json-v1' : 'gzip-base64-json-v1',
    data: typeof row.data === 'string' ? row.data : '',
    sampleCount: typeof row.sample_count === 'number' ? row.sample_count : 0,
    byteSize: typeof row.byte_size === 'number' ? row.byte_size : 0,
    sha256: typeof row.sha256 === 'string' ? row.sha256 : null,
  }
  const result = await decodeLocal({ ...encoded, activityId, synced: true, lastAccessedAt: Date.now() })
  if (result.status === 'ready') {
    await storeStream(userId, activityId, encoded, true)
    await evictRunStreams(userId, undefined, activityId)
  }
  return result
}

async function fetchRemoteIndex(userId: string): Promise<RunActivitySummary[]> {
  const rows = await runDb<Record<string, unknown>[]>(
    async () => {
      const { data, error } = await supabase
        .from('run_activities')
        .select(SUMMARY_COLUMNS)
        .eq('user_id', userId)
        .order('started_at', { ascending: false })
        .limit(INDEX_LIMIT)
      return { data: (data as Record<string, unknown>[] | null) ?? [], error }
    },
    { fallback: 'Could not load your recorded runs. Please try again.' },
  )
  const out: RunActivitySummary[] = []
  for (const row of rows ?? []) {
    const summary = summaryFromRow(row)
    if (summary) out.push(summary)
  }
  return out
}

/**
 * Every rich run for history linking (`free_runs.ref === id`), newest first:
 * the server list (cached for offline use) merged with runs saved on this
 * device that have not synced yet, minus deletes that have not synced yet.
 */
export async function loadRunActivityIndex(): Promise<RunActivitySummary[]> {
  const userId = await getAuthUserId()
  // Read local state before the server list, so a run that finishes syncing
  // during the request is never mistaken for one deleted elsewhere.
  const locals = await listLocalRunActivities(userId)
  let remote = await getCachedValue<RunActivitySummary[]>(userId, RUN_ACTIVITY_INDEX_KEY)
  let fresh = false
  if (!isBrowserOffline()) {
    try {
      remote = await fetchRemoteIndex(userId)
      await setCachedValue(userId, RUN_ACTIVITY_INDEX_KEY, remote)
      fresh = true
    } catch (error) {
      if (!isConnectivityError(error)) throw error
    }
  }
  // Cached entries from before walks existed lack activityType; treat them as runs.
  const normalizedRemote = (remote ?? []).map(summary => ({
    ...summary,
    activityType: summary.activityType === 'walk' ? 'walk' as const : 'run' as const,
  }))
  const deleted = new Set(await listLocalRunDeleted(userId))
  const byId = new Map<string, RunActivitySummary>()
  for (const summary of normalizedRemote) byId.set(summary.id, summary)

  // A synced local copy missing from a fresh, complete server list was deleted
  // on another device: drop it here too.
  if (fresh && remote && remote.length < INDEX_LIMIT) {
    for (const record of locals) {
      if (record.syncState === 'synced' && !byId.has(record.activity.id)) {
        await deleteLocalRunActivity(userId, record.activity.id)
      }
    }
  }
  for (const record of locals) {
    const id = record.activity.id
    if (record.syncState === 'pending' || byId.has(id)) byId.set(id, toSummary(record.activity))
  }
  return [...byId.values()]
    .filter(summary => !deleted.has(summary.id))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id))
}

/** Ids of rich runs, for marking history entries that have a detail page. */
export function richRunIds(index: readonly RunActivitySummary[]): Set<string> {
  return new Set(index.map(summary => summary.id))
}

/**
 * Changes title, notes and RPE (the only editable fields). Fields left out keep
 * their current value. Works offline; newer edits win across devices.
 */
export async function updateRunActivityDetails(activityId: string, input: Partial<RunActivityDetails>): Promise<RunActivity> {
  const userId = await getAuthUserId()
  return withRunLock(userId, async () => {
    const current = await loadRunActivity(activityId)
    if (!current) throw appError('not-found', 'That run was not found.')
    const details = normaliseDetails({
      title: input.title !== undefined ? input.title : current.title,
      notes: input.notes !== undefined ? input.notes : current.notes,
      rpe: input.rpe !== undefined ? input.rpe : current.rpe,
    }, activityTypeLabel(current.activityType))
    const problem = validateDetails(details)
    if (problem) throw appError('validation', problem)
    const record = await getLocalRunActivity(userId, activityId)
    const updated: RunActivity = { ...current, ...details, clientUpdatedAt: nextEditTime(current.clientUpdatedAt) }
    await putLocalRunActivity(userId, {
      ...record,
      activity: updated,
      syncState: record?.syncState ?? 'pending',
      savedAt: record?.savedAt ?? Date.now(),
    })
    await patchCachedFreeRunNotes(userId, activityId, updated.notes)
    const payload: RunActivityUpdatePayload = {
      activityId, title: updated.title, notes: updated.notes, rpe: updated.rpe, clientUpdatedAt: updated.clientUpdatedAt,
    }
    await enqueueMutation(userId, MUTATION_TYPES.runActivityUpdate, payload)
    return updated
  })
}

/**
 * Deletes a run everywhere (activity, splits, stream, its run-list summary)
 * and returns a backup for Undo. Works offline.
 */
export async function deleteRunActivity(activityId: string): Promise<RunActivityBackup | null> {
  const userId = await getAuthUserId()
  return withRunLock(userId, async () => {
    const activity = await loadRunActivity(activityId)
    let stream: EncodedStream | null = null
    if (activity) {
      // Keep the route for Undo in memory only; the stored copy is deleted below.
      let cached = await getLocalRunStream(userId, activityId)
      if (!cached) {
        await loadRunActivityStream(activityId).catch(() => null)
        cached = await getLocalRunStream(userId, activityId)
      }
      if (cached) {
        stream = {
          encoding: cached.encoding, data: cached.data, sampleCount: cached.sampleCount,
          byteSize: cached.byteSize, sha256: cached.sha256,
        }
      }
    }
    await markLocalRunDeleted(userId, activityId)
    await deleteLocalRunActivity(userId, activityId)
    await removeCachedFreeRunByRef(userId, activityId)
    const payload: RunActivityDeletePayload = { activityId }
    await enqueueMutation(userId, MUTATION_TYPES.runActivityDelete, payload)
    return activity ? { activity, stream } : null
  })
}

/** Undo for `deleteRunActivity`: saves the run again (clearing the server tombstone). */
export async function restoreRunActivity(backup: RunActivityBackup): Promise<RunActivity> {
  const userId = await getAuthUserId()
  return withRunLock(userId, async () => {
    const activity: RunActivity = { ...backup.activity, clientUpdatedAt: nextEditTime(backup.activity.clientUpdatedAt) }
    if (backup.stream) await storeStream(userId, activity.id, backup.stream, false)
    await storeAndQueue(userId, activity, true)
    return activity
  })
}

export type RunActivityView =
  | { status: 'ready'; activity: RunActivity; syncState: RunSyncState }
  /** Never existed, or deleted (here or on another device). */
  | { status: 'missing' }
  /** Not on this device and the device is offline. */
  | { status: 'offline' }

/** Everything the run detail page needs to decide what to show. */
export async function loadRunActivityView(activityId: string): Promise<RunActivityView> {
  const userId = await getAuthUserId()
  const activity = await loadRunActivity(activityId)
  if (activity) {
    const record = await getLocalRunActivity(userId, activityId)
    return { status: 'ready', activity, syncState: record?.syncState ?? 'synced' }
  }
  if (await isLocalRunDeleted(userId, activityId)) return { status: 'missing' }
  return isBrowserOffline() ? { status: 'offline' } : { status: 'missing' }
}

/**
 * Run-list entries for rich runs saved on this device that have not reached
 * the server yet, so a refreshed server list never hides them while their
 * upload is still queued.
 */
export async function loadPendingRichFreeRuns(): Promise<FreeRun[]> {
  const userId = await getAuthUserId()
  const deleted = new Set(await listLocalRunDeleted(userId))
  return (await listLocalRunActivities(userId))
    .filter(record => record.syncState === 'pending' && typeof record.freeRunLocalId === 'number' && !deleted.has(record.activity.id))
    .map(record => linkedFreeRun(record.activity, record.freeRunLocalId ?? 0))
}
