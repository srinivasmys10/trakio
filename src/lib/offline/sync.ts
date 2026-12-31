import { isConnectivityError, toErrorMessage } from '../errors'
import { isRetryableError } from '../retry'
import { isBrowserOffline } from './readCache'
import {
  enqueueMutation, listMutations, removeMutation, retryFailedMutations, subscribeOfflineQueue,
  updateMutation, type OfflineMutation,
} from './queue'
import {
  listLibraryDraftRecords, readLibraryDraft, subscribeLibraryDrafts, type LibraryDraft,
} from './drafts'
import { UnresolvedTempIdError } from './tempIds'
import { replayMutation } from './replay'
import { getOfflineStorage } from './storage'
import {
  MUTATION_TYPES, type SlotAddManyPayload, type FreeRunAddPayload, type RunActivitySavePayload,
} from './mutationTypes'

// ─── Offline sync manager ─────────────────────────────────────────────────────
// Replays queued mutations when the app starts, when connectivity returns, on
// visibility changes, and after local writes. A cross-tab lock ensures only one
// tab replays at a time (Web Locks with a localStorage lease fallback).

export interface SyncLocks {
  request<T>(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown | null) => Promise<T>,
  ): Promise<T>
}

export interface SyncLockEnv {
  locks?: SyncLocks | null
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  now?: () => number
  owner?: string
  leaseMs?: number
  /** Time to wait before re-reading the fallback lease so simultaneous writers settle. */
  settleMs?: number
}

const SYNC_LOCK_NAME = 'trakio-offline-sync'
const SYNC_LOCK_KEY = 'trakio_offline_sync_lock_v1'
let memoryLockHeld = false

function defaultLocks(): SyncLocks | null {
  try {
    if (typeof navigator !== 'undefined') {
      const locks = (navigator as Navigator & { locks?: SyncLocks }).locks
      if (locks && typeof locks.request === 'function') return locks
    }
  } catch {
    /* ignore */
  }
  return null
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    /* ignore */
  }
  return null
}

/**
 * Runs `fn` only if this tab can acquire the cross-tab sync lock. With
 * `navigator.locks`, a held lock makes another tab's attempt return
 * `{ acquired: false }` immediately instead of waiting.
 */
export async function withSyncLock<T>(
  fn: () => Promise<T>,
  env: SyncLockEnv = {},
): Promise<{ acquired: boolean; value?: T }> {
  const locks = env.locks === undefined ? defaultLocks() : env.locks
  if (locks) {
    return locks.request(SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return { acquired: false }
      const value = await fn()
      return { acquired: true, value }
    })
  }

  const storage = env.storage === undefined ? defaultStorage() : env.storage
  if (!storage) {
    if (memoryLockHeld) return { acquired: false }
    memoryLockHeld = true
    try {
      return { acquired: true, value: await fn() }
    } finally {
      memoryLockHeld = false
    }
  }

  const now = env.now ?? Date.now
  const owner = env.owner ?? `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const nonce = Math.random().toString(36).slice(2, 12)
  const leaseMs = env.leaseMs ?? 15_000
  const settleMs = env.settleMs ?? 25
  const readLock = (): { owner?: string; nonce?: string; expires?: number } | null => {
    try {
      const raw = storage.getItem(SYNC_LOCK_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as { owner?: string; nonce?: string; expires?: number }
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  }
  const isOurs = (lock: { owner?: string; nonce?: string } | null): boolean =>
    !!lock && lock.owner === owner && lock.nonce === nonce
  const writeLock = (expires: number): void => {
    try {
      storage.setItem(SYNC_LOCK_KEY, JSON.stringify({ owner, nonce, expires }))
    } catch {
      /* a failed renewal cannot unlock; release still checks ownership */
    }
  }
  const validOther = (lock: { owner?: string; nonce?: string; expires?: number } | null): boolean =>
    !!lock && typeof lock.expires === 'number' && lock.expires > now() && lock.owner !== owner
  const existing = readLock()
  if (validOther(existing)) return { acquired: false }
  try {
    storage.setItem(SYNC_LOCK_KEY, JSON.stringify({ owner, nonce, expires: now() + leaseMs }))
  } catch {
    if (memoryLockHeld) return { acquired: false }
    memoryLockHeld = true
    try {
      return { acquired: true, value: await fn() }
    } finally {
      memoryLockHeld = false
    }
  }
  // localStorage has no compare-and-swap. Wait for near-simultaneous writers to
  // settle, then confirm our exact nonce still owns the lease before running.
  if (settleMs > 0) await new Promise(resolve => setTimeout(resolve, settleMs))
  const confirmed = readLock()
  if (!isOurs(confirmed)) {
    // Another tab overwrote us while settling. Do not remove its lease.
    return { acquired: false }
  }
  // Keep a long sync's lease alive so another tab cannot take over midway.
  const heartbeatMs = Math.max(1000, Math.floor(leaseMs / 3))
  const heartbeat = setInterval(() => {
    const current = readLock()
    if (!isOurs(current)) {
      clearInterval(heartbeat)
      return
    }
    writeLock(now() + leaseMs)
  }, heartbeatMs)
  try {
    return { acquired: true, value: await fn() }
  } finally {
    clearInterval(heartbeat)
    const current = readLock()
    if (isOurs(current)) {
      try { storage.removeItem(SYNC_LOCK_KEY) } catch { /* ignore */ }
    }
  }
}

export function resetSyncLockForTests(): void {
  memoryLockHeld = false
}

// ─── Observable status for UI ─────────────────────────────────────────────────

export interface DraftSummary {
  localId: number
  name: string
  status: LibraryDraft['status']
  error?: string
}

export interface OfflineStatusSnapshot {
  userId: string | null
  online: boolean
  syncing: boolean
  pending: number
  failed: number
  drafts: DraftSummary[]
  lastError: string | null
  lastSyncedAt: number | null
}

let activeUser: string | null = null
let syncing = false
let lastError: string | null = null
let lastSyncedAt: number | null = null
let attachStarted = false
let statusGeneration = 0
let scheduledSync: ReturnType<typeof setTimeout> | null = null
let stopListeners: (() => void) | null = null
let syncedListenersAttached = false
const syncChains = new Map<string, Promise<unknown>>()
const dataEpochs = new Map<string, number>()

let snapshot: OfflineStatusSnapshot = {
  userId: null,
  online: !isBrowserOffline(),
  syncing: false,
  pending: 0,
  failed: 0,
  drafts: [],
  lastError: null,
  lastSyncedAt: null,
}

const statusListeners = new Set<() => void>()

export function subscribeOfflineStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => { statusListeners.delete(listener) }
}

export function getOfflineStatusSnapshot(): OfflineStatusSnapshot {
  return snapshot
}

function publishSnapshot(patch: Partial<OfflineStatusSnapshot>): void {
  snapshot = { ...snapshot, ...patch }
  for (const listener of [...statusListeners]) listener()
}

export async function refreshOfflineStatus(userIdOverride?: string | null): Promise<void> {
  const generation = ++statusGeneration
  const userId = userIdOverride === undefined ? activeUser : userIdOverride
  const online = !isBrowserOffline()
  let pending = 0
  let failed = 0
  let drafts: DraftSummary[] = []
  if (userId) {
    try {
      const mutations = await listMutations(userId)
      pending = mutations.filter(m => m.status === 'pending').length
      failed = mutations.filter(m => m.status === 'failed').length
      const records = await listLibraryDraftRecords(userId)
      drafts = records.map(record => ({
        localId: record.localId,
        name: record.item.name,
        status: record.status,
        error: record.error,
      }))
    } catch {
      // Keep the last known counts for this user instead of flashing 0 pending
      // on a transient storage read failure.
      if (snapshot.userId === userId) {
        pending = snapshot.pending
        failed = snapshot.failed
        drafts = snapshot.drafts
      }
    }
  }
  if (generation !== statusGeneration) return
  publishSnapshot({ userId, online, syncing, pending, failed, drafts, lastError, lastSyncedAt })
}

export function emitOfflineSynced(userId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('trakio:offline-synced', { detail: { userId } }))
  } catch {
    /* ignore */
  }
}

// ─── Replay ───────────────────────────────────────────────────────────────────

export interface SyncResult {
  processed: number
  failed: number
  pending: number
  skipped?: boolean
  lockBusy?: boolean
}

function mutationCreatesLocalId(mutation: OfflineMutation, entity: string, localId: number): boolean {
  const payload = mutation.payload as Record<string, unknown> | null
  if (!payload || typeof payload !== 'object') return false
  if (entity === 'slot' && mutation.type === MUTATION_TYPES.slotAdd) {
    const entries = (payload as unknown as SlotAddManyPayload).entries
    return Array.isArray(entries) && entries.some(entry => entry && entry.localId === localId)
  }
  if (entity === 'run' && mutation.type === MUTATION_TYPES.freeRunAdd) {
    return (payload as unknown as FreeRunAddPayload).localId === localId
  }
  if (entity === 'run' && mutation.type === MUTATION_TYPES.runActivitySave) {
    return (payload as unknown as RunActivitySavePayload).freeRunLocalId === localId
  }
  return false
}

function isPermanentUnresolved(
  mutation: OfflineMutation,
  error: UnresolvedTempIdError,
  remaining: OfflineMutation[],
): boolean {
  if (error.entity === 'exercise') return false
  return !remaining.some(other => other.id !== mutation.id && mutationCreatesLocalId(other, error.entity, error.localId))
}

function isNetworkSyncError(error: unknown): boolean {
  return isBrowserOffline() || isConnectivityError(error) || isRetryableError(error, { idempotent: true })
}

export function syncNow(options: { userId?: string; forceFailed?: boolean } = {}): Promise<SyncResult> {
  const userId = options.userId ?? activeUser
  // Serialize replay per user inside this tab as well as across tabs: a second
  // trigger while one pass is running queues a fresh pass after it.
  const previous = userId ? syncChains.get(userId) ?? Promise.resolve() : Promise.resolve()
  const run = previous.then(() => syncNowInner(options), () => syncNowInner(options))
  if (userId) {
    const tail = run.then(() => undefined, () => undefined)
    syncChains.set(userId, tail)
    void tail.then(() => {
      if (syncChains.get(userId) === tail) syncChains.delete(userId)
    })
  }
  return run
}

async function syncNowInner(options: { userId?: string; forceFailed?: boolean } = {}): Promise<SyncResult> {
  const userId = options.userId ?? activeUser
  const empty: SyncResult = { processed: 0, failed: 0, pending: 0 }
  if (!userId || isBrowserOffline()) return { ...empty, skipped: true }
  const epoch = dataEpochs.get(userId) ?? 0
  const cleared = () => (dataEpochs.get(userId) ?? 0) !== epoch

  let lockResult: { acquired: boolean; value?: SyncResult }
  try {
    lockResult = await withSyncLock(async (): Promise<SyncResult> => {
      syncing = true
      publishSnapshot({ syncing: true, online: !isBrowserOffline(), userId, lastError })
      let processed = 0
      let failed = 0
      let pending = 0
      let runError: string | null = null
      try {
        if (options.forceFailed) await retryFailedMutations(userId)
        const mutations = await listMutations(userId)
        for (let index = 0; index < mutations.length; index++) {
          if (cleared()) break
          const mutation = mutations[index]
          if (mutation.status !== 'pending') continue
          if (isBrowserOffline()) {
            pending += 1
            continue
          }
          try {
            await replayMutation(userId, mutation)
            if (cleared()) break
            await removeMutation(userId, mutation.id)
            processed += 1
          } catch (error) {
            if (cleared()) break
            if (error instanceof UnresolvedTempIdError) {
              const remaining = mutations.slice(index + 1)
              const draftStillExists = error.entity === 'exercise'
                ? (await readLibraryDraft(userId, error.localId)) !== null
                : true
              if (draftStillExists && !isPermanentUnresolved(mutation, error, remaining)) {
                await updateMutation({
                  ...mutation,
                  status: 'pending',
                  lastError: error.entity === 'exercise'
                    ? 'Waiting for the library draft to be published.'
                    : 'Waiting for an earlier change to sync.',
                })
                pending += 1
                continue
              }
              const message = error.entity === 'exercise'
                ? 'The draft exercise was removed before this change synced.'
                : 'An earlier change this depends on did not sync.'
              runError = message
              await updateMutation({
                ...mutation,
                status: 'failed',
                attempts: mutation.attempts + 1,
                lastError: message,
              })
              failed += 1
              continue
            }

            if (isNetworkSyncError(error)) {
              const message = toErrorMessage(error, 'Could not sync changes yet. Will retry when online.')
              runError = message
              await updateMutation({
                ...mutation,
                attempts: mutation.attempts + 1,
                lastError: message,
                status: 'pending',
              })
              pending += 1
              // Remaining mutations wait for the next trigger; stop hammering an
              // unreachable network.
              pending += mutations.slice(index + 1).filter(m => m.status === 'pending').length
              break
            }

            const message = toErrorMessage(error, 'This change could not be synced.')
            runError = message
            await updateMutation({
              ...mutation,
              attempts: mutation.attempts + 1,
              lastError: message,
              status: 'failed',
            })
            failed += 1
          }
        }
      } catch (error) {
        runError = toErrorMessage(error, 'Could not sync changes yet.')
      } finally {
        syncing = false
      }
      lastError = runError
      if (processed > 0) lastSyncedAt = Date.now()
      publishSnapshot({
        syncing: false,
        online: !isBrowserOffline(),
        pending,
        failed,
        lastError,
        lastSyncedAt,
      })
      if (processed > 0) emitOfflineSynced(userId)
      return { processed, failed, pending }
    })
  } catch (error) {
    // A lock implementation failure must never leave the UI stuck syncing.
    syncing = false
    lastError = toErrorMessage(error, 'Could not sync changes yet.')
    publishSnapshot({ syncing: false, online: !isBrowserOffline(), lastError })
    await refreshOfflineStatus(userId).catch(() => undefined)
    return { ...empty, pending: getOfflineStatusSnapshot().pending }
  }

  if (!lockResult.acquired) return { ...empty, lockBusy: true }
  const result = lockResult.value ?? empty
  await refreshOfflineStatus(userId)
  return result
}

export async function retryOfflineSync(): Promise<SyncResult> {
  const userId = activeUser
  if (!userId) return { processed: 0, failed: 0, pending: 0 }
  return syncNow({ userId, forceFailed: true })
}

export function scheduleSync(): void {
  if (!attachStarted || !activeUser || isBrowserOffline()) return
  if (scheduledSync) clearTimeout(scheduledSync)
  scheduledSync = setTimeout(() => {
    scheduledSync = null
    void syncNow()
  }, 20)
}

function ensureSubscriptions(): void {
  if (syncedListenersAttached) return
  syncedListenersAttached = true
  subscribeOfflineQueue((event) => {
    void refreshOfflineStatus()
    if (event === 'added') scheduleSync()
  })
  subscribeLibraryDrafts(() => {
    void refreshOfflineStatus()
    scheduleSync()
  })
}

export function setActiveOfflineUser(userId: string | null): void {
  ensureSubscriptions()
  if (activeUser === userId) {
    void refreshOfflineStatus()
    return
  }
  activeUser = userId
  lastError = null
  lastSyncedAt = null
  publishSnapshot({ userId, online: !isBrowserOffline(), lastError: null, lastSyncedAt: null })
  void refreshOfflineStatus()
  if (userId && !isBrowserOffline()) void syncNow({ userId })
}

/** Removes every cached snapshot, draft, temp mapping and queued change for a user. */
export async function clearOfflineUserData(
  userId: string,
  options: { throwOnFailure?: boolean } = {},
): Promise<void> {
  // Invalidate any in-flight/queued replay, detach the active user and wait for
  // the sync chain to stop before wiping, so it cannot recreate old records.
  dataEpochs.set(userId, (dataEpochs.get(userId) ?? 0) + 1)
  if (activeUser === userId) {
    activeUser = null
    if (scheduledSync) {
      clearTimeout(scheduledSync)
      scheduledSync = null
    }
    lastError = null
    lastSyncedAt = null
    publishSnapshot({
      userId: null,
      online: !isBrowserOffline(),
      syncing: false,
      pending: 0,
      failed: 0,
      drafts: [],
      lastError: null,
      lastSyncedAt: null,
    })
  }
  for (;;) {
    const chain = syncChains.get(userId)
    if (!chain) break
    await chain.catch(() => undefined)
    if (syncChains.get(userId) === chain) break
  }
  let clearError: unknown = null
  try {
    await getOfflineStorage().clearUser(userId)
  } catch (error) {
    clearError = error
  }
  await refreshOfflineStatus()
  if (clearError && options.throwOnFailure) throw clearError
}

/**
 * Refresh status and drain the queue when the app comes back to the
 * foreground (used by the native shell as well as browser focus events).
 */
export function syncWhenForeground(): void {
  if (typeof window === 'undefined') return
  publishSnapshot({ online: !isBrowserOffline() })
  void refreshOfflineStatus()
  if (!isBrowserOffline()) void syncNow()
}

export function startOfflineSync(initialUserId?: string | null): void {
  ensureSubscriptions()
  if (initialUserId !== undefined) setActiveOfflineUser(initialUserId)
  else void refreshOfflineStatus()

  if (attachStarted) return
  attachStarted = true

  if (typeof window === 'undefined') return
  const onOnline = () => {
    publishSnapshot({ online: true })
    void refreshOfflineStatus()
    void syncNow()
  }
  const onOffline = () => {
    publishSnapshot({ online: false })
    void refreshOfflineStatus()
  }
  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      syncWhenForeground()
    }
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  window.addEventListener('focus', onVisibility)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  stopListeners = () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    window.removeEventListener('focus', onVisibility)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
  }
  if (!isBrowserOffline()) void syncNow()
}

export function stopOfflineSyncForTests(): void {
  if (scheduledSync) {
    clearTimeout(scheduledSync)
    scheduledSync = null
  }
  stopListeners?.()
  stopListeners = null
  attachStarted = false
  activeUser = null
  syncing = false
  lastError = null
  lastSyncedAt = null
  statusGeneration += 1
  syncChains.clear()
  dataEpochs.clear()
  resetSyncLockForTests()
  snapshot = {
    userId: null,
    online: !isBrowserOffline(),
    syncing: false,
    pending: 0,
    failed: 0,
    drafts: [],
    lastError: null,
    lastSyncedAt: null,
  }
}

/** Convenience used by data-layer writes to queue and request a background sync. */
export async function queueOfflineMutation<T>(userId: string, type: string, payload: T): Promise<OfflineMutation<T>> {
  const mutation = await enqueueMutation(userId, type, payload)
  scheduleSync()
  return mutation
}

// Re-exported for consumers that shouldn't import the low-level queue module.
export { listMutations, removeMutation }
