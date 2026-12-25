import type { RunActivity } from '../running/activityRecord'
import type { EncodedStream } from '../running/streamCodec'
import { getOfflineStorage, userScopedKey } from './storage'

// ─── Local store for rich run activities ──────────────────────────────────────
// Activities and their compressed streams live on the device first (PLAN.md
// §3.6): a run is written here before anything is queued, so a crash or an
// offline finish can never lose it. Keys are `${userId}::${activityId}`, so
// sign-out / account-switch cleanup (`clearUser`) removes them with everything
// else. Streams are stored separately so lists never load large blobs.
//
// Synced streams are a cache and may be evicted (least recently used) when
// they exceed `RUN_STREAM_CACHE_LIMIT_CHARS`; unsynced streams never are.
// A pending delete leaves a small marker in `meta` until it has synced, so a
// stale server list cannot bring the run back on screen.

export type RunSyncState = 'pending' | 'synced'

export interface LocalRunActivity {
  activity: RunActivity
  syncState: RunSyncState
  savedAt: number
  /** Local id of the run-list (free_runs) entry while the save is queued. */
  freeRunLocalId?: number
}

export interface LocalRunStream extends EncodedStream {
  activityId: string
  synced: boolean
  lastAccessedAt: number
}

/** Roughly 200 MB of base64 stream data per account on this device. */
export const RUN_STREAM_CACHE_LIMIT_CHARS = 200 * 1024 * 1024

const key = (userId: string, activityId: string) => userScopedKey(userId, activityId)
const deletedKey = (userId: string, activityId: string) => userScopedKey(userId, `runDeleted:${activityId}`)

export async function getLocalRunActivity(userId: string, activityId: string): Promise<LocalRunActivity | null> {
  return getOfflineStorage().get<LocalRunActivity>('runActivities', key(userId, activityId))
}

export async function putLocalRunActivity(userId: string, record: LocalRunActivity): Promise<void> {
  await getOfflineStorage().put('runActivities', key(userId, record.activity.id), record)
}

export async function listLocalRunActivities(userId: string): Promise<LocalRunActivity[]> {
  const entries = await getOfflineStorage().entries<LocalRunActivity>('runActivities', `${userId}::`)
  return entries.map(entry => entry.value)
}

export async function getLocalRunStream(userId: string, activityId: string): Promise<LocalRunStream | null> {
  return getOfflineStorage().get<LocalRunStream>('runStreams', key(userId, activityId))
}

export async function putLocalRunStream(userId: string, stream: LocalRunStream): Promise<void> {
  await getOfflineStorage().put('runStreams', key(userId, stream.activityId), stream)
}

/** Marks a stream as just used, for LRU eviction. */
export async function touchLocalRunStream(userId: string, activityId: string, now = Date.now()): Promise<void> {
  const stream = await getLocalRunStream(userId, activityId)
  if (stream) await putLocalRunStream(userId, { ...stream, lastAccessedAt: now })
}

/** Removes a run and its stream from this device. */
export async function deleteLocalRunActivity(userId: string, activityId: string): Promise<void> {
  const storage = getOfflineStorage()
  await storage.delete('runStreams', key(userId, activityId))
  await storage.delete('runActivities', key(userId, activityId))
}

/** After the server accepted the run: the record and stream are no longer the only copy. */
export async function markLocalRunSynced(userId: string, activityId: string): Promise<void> {
  const record = await getLocalRunActivity(userId, activityId)
  if (record && record.syncState !== 'synced') await putLocalRunActivity(userId, { ...record, syncState: 'synced' })
  const stream = await getLocalRunStream(userId, activityId)
  if (stream && !stream.synced) await putLocalRunStream(userId, { ...stream, synced: true })
}

export async function markLocalRunDeleted(userId: string, activityId: string, now = Date.now()): Promise<void> {
  await getOfflineStorage().put('meta', deletedKey(userId, activityId), now)
}

export async function clearLocalRunDeleted(userId: string, activityId: string): Promise<void> {
  await getOfflineStorage().delete('meta', deletedKey(userId, activityId))
}

export async function isLocalRunDeleted(userId: string, activityId: string): Promise<boolean> {
  return (await getOfflineStorage().get<number>('meta', deletedKey(userId, activityId))) !== null
}

export async function listLocalRunDeleted(userId: string): Promise<string[]> {
  const prefix = deletedKey(userId, '')
  const entries = await getOfflineStorage().entries<number>('meta', prefix)
  return entries.map(entry => entry.key.slice(prefix.length))
}

/**
 * Evicts least-recently-used synced streams until the account's local streams
 * fit `limitChars`. Never touches unsynced streams or `keepActivityId`.
 * Returns the ids evicted.
 */
export async function evictRunStreams(
  userId: string,
  limitChars = RUN_STREAM_CACHE_LIMIT_CHARS,
  keepActivityId?: string,
): Promise<string[]> {
  const storage = getOfflineStorage()
  const streams = (await storage.entries<LocalRunStream>('runStreams', `${userId}::`)).map(entry => entry.value)
  let total = streams.reduce((sum, s) => sum + s.data.length, 0)
  if (total <= limitChars) return []
  const evicted: string[] = []
  const candidates = streams
    .filter(s => s.synced && s.activityId !== keepActivityId)
    .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
  for (const stream of candidates) {
    if (total <= limitChars) break
    await storage.delete('runStreams', key(userId, stream.activityId))
    total -= stream.data.length
    evicted.push(stream.activityId)
  }
  return evicted
}
