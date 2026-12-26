import type { KnownInterruption, ManualPause, RawFix, TimedValue } from '../running/trackTypes'
import type { ActivityType } from '../running/activityRecord'
import { getOfflineStorage, userScopedKey } from './storage'

// ─── In-progress recording, persisted as it happens ──────────────────────────
// A web recording is written to IndexedDB while it runs (PLAN.md §3.5.5), so a
// reload, tab crash or closed browser keeps everything up to the last flush:
// session metadata under `${userId}::active`, accepted-or-not raw fixes in
// append-only chunks `${userId}::chunk:<sessionId>:<n>`. One recording per
// account. Keys are user-scoped, so sign-out cleanup (`clearUser`) removes it;
// the app asks before signing out while a run is recording.

export interface RecordingMeta {
  id: string
  ownerId: string
  /** Chosen activity type when recording started; older saved sessions default to 'run'. */
  activityType?: ActivityType
  /** Wall-clock start, epoch ms; elapsed time after a reload is measured from this. */
  startedAtWall: number
  timezone: string
  autoPause: boolean
  paused: boolean
  /** Start of the open manual pause, ms from start. */
  pauseStartMs: number | null
  manualPauses: ManualPause[]
  interruptions: KnownInterruption[]
  /** Start of an open hidden-page period, ms from start. */
  hiddenStartMs: number | null
  chunkCount: number
  /** Time of the newest persisted fix (or event), ms from start. */
  lastTMs: number
  savedAtWall: number
}

export interface SavedRecording {
  meta: RecordingMeta
  fixes: RawFix[]
  /** Heart-rate samples captured by a strap during the session. */
  heartRate?: TimedValue[]
  /** Next free chunk index (a chunk can land just before a crash stops the metadata save). */
  nextChunk?: number
}

const META = (userId: string) => userScopedKey(userId, 'active')
const CHUNK_PREFIX = (userId: string, id: string) => userScopedKey(userId, `chunk:${id}:`)
const CHUNK = (userId: string, id: string, n: number) => `${CHUNK_PREFIX(userId, id)}${String(n).padStart(6, '0')}`
const HR_KEY = (userId: string, id: string) => userScopedKey(userId, `hr:${id}`)
const ALL_CHUNKS_PREFIX = (userId: string) => userScopedKey(userId, 'chunk:')
const ALL_HR_PREFIX = (userId: string) => userScopedKey(userId, 'hr:')

export async function saveRecordingMeta(meta: RecordingMeta): Promise<void> {
  await getOfflineStorage().put('recordings', META(meta.ownerId), meta)
}

export async function appendRecordingChunk(userId: string, sessionId: string, index: number, fixes: readonly RawFix[]): Promise<void> {
  await getOfflineStorage().put('recordings', CHUNK(userId, sessionId, index), [...fixes])
}

export async function saveRecordingHeartRate(userId: string, sessionId: string, samples: readonly TimedValue[]): Promise<void> {
  await getOfflineStorage().put('recordings', HR_KEY(userId, sessionId), samples.map(s => ({ ...s })))
}

/** The account's unfinished recording, with every persisted fix in order, or null. */
export async function loadSavedRecording(userId: string): Promise<SavedRecording | null> {
  const storage = getOfflineStorage()
  const meta = await storage.get<RecordingMeta>('recordings', META(userId))
  if (!meta || meta.ownerId !== userId) return null
  const chunks = await storage.entries<RawFix[]>('recordings', CHUNK_PREFIX(userId, meta.id))
  chunks.sort((a, b) => a.key.localeCompare(b.key))
  const fixes: RawFix[] = []
  let nextChunk = 0
  // Every complete chunk counts, including one written just before the
  // metadata save was interrupted; a torn write is simply not a valid array.
  for (const chunk of chunks) {
    if (!Array.isArray(chunk.value)) continue
    fixes.push(...chunk.value)
    const n = Number(chunk.key.slice(chunk.key.lastIndexOf(':') + 1))
    if (Number.isFinite(n)) nextChunk = Math.max(nextChunk, n + 1)
  }
  fixes.sort((a, b) => a.tMs - b.tMs)
  const rawHeartRate = await storage.get<TimedValue[]>('recordings', HR_KEY(userId, meta.id))
  const heartRate = Array.isArray(rawHeartRate)
    ? rawHeartRate.filter(s => s && typeof s.tMs === 'number' && Number.isFinite(s.tMs) && typeof s.value === 'number' && Number.isFinite(s.value))
        .map(s => ({ tMs: s.tMs, value: s.value }))
        .sort((a, b) => a.tMs - b.tMs)
    : []
  return { meta, fixes, ...(heartRate.length ? { heartRate } : {}), nextChunk }
}

export async function hasSavedRecording(userId: string): Promise<boolean> {
  return (await getOfflineStorage().get<RecordingMeta>('recordings', META(userId))) !== null
}

export async function clearSavedRecording(userId: string): Promise<void> {
  const storage = getOfflineStorage()
  const meta = await storage.get<RecordingMeta>('recordings', META(userId))
  if (meta) {
    await storage.deletePrefix('recordings', CHUNK_PREFIX(userId, meta.id))
    await storage.delete('recordings', HR_KEY(userId, meta.id))
  }
  // Also remove orphaned chunks from a previous session whose metadata was lost.
  await storage.deletePrefix('recordings', ALL_CHUNKS_PREFIX(userId))
  await storage.deletePrefix('recordings', ALL_HR_PREFIX(userId))
  await storage.delete('recordings', META(userId))
}
