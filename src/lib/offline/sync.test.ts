import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appError } from '../errors'

const { replayMock } = vi.hoisted(() => ({
  replayMock: vi.fn(),
}))

vi.mock('./replay', () => ({ replayMutation: replayMock }))

import {
  clearOfflineUserData, getOfflineStatusSnapshot, refreshOfflineStatus, retryOfflineSync,
  setActiveOfflineUser, startOfflineSync, stopOfflineSyncForTests, subscribeOfflineStatus,
  syncNow, withSyncLock, type SyncLockEnv, type SyncLocks,
} from './sync'
import { enqueueMutation, listMutations, updateMutation } from './queue'
import { createLibraryDraft, deleteLibraryDraft } from './drafts'
import { UnresolvedTempIdError, getTempId, setTempId } from './tempIds'
import { getCachedValue, setCachedValue } from './readCache'
import { getOfflineStorage, resetOfflineStorageForTests } from './storage'

function makeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { dump: () => Map<string, string> } {
  const store = new Map<string, string>()
  return {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, value) },
    removeItem: key => { store.delete(key) },
    dump: () => store,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

beforeEach(() => {
  vi.resetAllMocks()
  stopOfflineSyncForTests()
  resetOfflineStorageForTests()
  replayMock.mockResolvedValue(undefined)
})

afterEach(() => {
  stopOfflineSyncForTests()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('cross-tab sync locking', () => {
  it('uses navigator.locks ifAvailable and reports a busy lock', async () => {
    const request = vi.fn(async (_name: string, options: { ifAvailable: boolean }, callback: (lock: unknown) => Promise<unknown>) => {
      expect(options).toEqual({ ifAvailable: true })
      return callback(null)
    })
    const env: SyncLockEnv = { locks: { request: request as unknown as SyncLocks['request'] }, storage: null }
    await expect(withSyncLock(async () => 1, env)).resolves.toEqual({ acquired: false })
    expect(request).toHaveBeenCalledWith('trakio-offline-sync', { ifAvailable: true }, expect.any(Function))

    const held = vi.fn(async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<unknown>) => callback({ name: 'lock' }))
    await expect(withSyncLock(async () => 2, { locks: { request: held as unknown as SyncLocks['request'] }, storage: null }))
      .resolves.toEqual({ acquired: true, value: 2 })
  })

  it('uses a localStorage lease so another tab cannot sync concurrently and clears it after', async () => {
    const storage = makeStorage()
    const gate = deferred<void>()
    const first = withSyncLock(async () => {
      await gate.promise
      return 'done'
    }, { locks: null, storage, now: () => 1000, owner: 'tab-a', leaseMs: 5000 })

    // The lease is written before the callback finishes.
    await Promise.resolve()
    expect(JSON.parse(storage.getItem('trakio_offline_sync_lock_v1')!)).toEqual({ owner: 'tab-a', nonce: expect.any(String), expires: 6000 })

    await expect(withSyncLock(async () => 'second', {
      locks: null, storage, now: () => 1000, owner: 'tab-b',
    })).resolves.toEqual({ acquired: false })

    gate.resolve()
    await expect(first).resolves.toEqual({ acquired: true, value: 'done' })
    expect(storage.getItem('trakio_offline_sync_lock_v1')).toBeNull()
  })

  it('loses the fallback lock if another writer overwrites it before the settle check', async () => {
    const store = new Map<string, string>()
    let writes = 0
    const storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value)
        writes += 1
        if (writes === 1) {
          // Simulate tab B racing in with its own lease before tab A re-reads.
          store.set(key, JSON.stringify({ owner: 'tab-b', nonce: 'other', expires: 9000 }))
        }
      },
      removeItem: key => { store.delete(key) },
    }
    const ran = vi.fn(async () => 'should not run')
    await expect(withSyncLock(ran, {
      locks: null, storage, now: () => 1000, owner: 'tab-a', leaseMs: 5000, settleMs: 5,
    })).resolves.toEqual({ acquired: false })
    expect(ran).not.toHaveBeenCalled()
    expect(JSON.parse(storage.getItem('trakio_offline_sync_lock_v1')!)).toEqual({
      owner: 'tab-b', nonce: 'other', expires: 9000,
    })
  })

  it('takes over an expired lease and allows the same owner to continue', async () => {
    const storage = makeStorage()
    storage.setItem('trakio_offline_sync_lock_v1', JSON.stringify({ owner: 'tab-a', expires: 100 }))
    await expect(withSyncLock(async () => 'fresh', {
      locks: null, storage, now: () => 200, owner: 'tab-b',
    })).resolves.toEqual({ acquired: true, value: 'fresh' })
    expect(storage.getItem('trakio_offline_sync_lock_v1')).toBeNull()

    const gate = deferred<void>()
    storage.setItem('trakio_offline_sync_lock_v1', JSON.stringify({ owner: 'tab-a', expires: 500 }))
    const held = withSyncLock(async () => {
      gate.resolve()
      return 'again'
    }, { locks: null, storage, now: () => 100, owner: 'tab-a' })
    await gate.promise
    await expect(held).resolves.toEqual({ acquired: true, value: 'again' })
  })

  it('falls back to an in-memory lock when storage throws or is unavailable', async () => {
    const throwing = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
      removeItem: () => { throw new Error('denied') },
    }
    const gate = deferred<void>()
    const first = withSyncLock(async () => {
      await gate.promise
      return 'first'
    }, { locks: null, storage: throwing })
    await expect(withSyncLock(async () => 'second', { locks: null, storage: throwing }))
      .resolves.toEqual({ acquired: false })
    gate.resolve()
    await expect(first).resolves.toEqual({ acquired: true, value: 'first' })

    const noStorageGate = deferred<void>()
    const noStorage = withSyncLock(async () => {
      await noStorageGate.promise
      return 'ok'
    }, { locks: null, storage: null })
    await expect(withSyncLock(async () => 'nope', { locks: null, storage: null }))
      .resolves.toEqual({ acquired: false })
    noStorageGate.resolve()
    await expect(noStorage).resolves.toEqual({ acquired: true, value: 'ok' })
  })
})

describe('sync replay orchestration', () => {
  it('skips when offline and keeps queued mutations untouched', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    const result = await syncNow({ userId: 'user-1' })
    expect(result).toMatchObject({ processed: 0, failed: 0, pending: 0, skipped: true })
    expect(replayMock).not.toHaveBeenCalled()
    expect(await listMutations('user-1')).toHaveLength(1)
  })

  it('replays pending mutations in order, removes them and records a sync timestamp', async () => {
    const first = await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    const second = await enqueueMutation('user-1', 'slot.complete', { ids: [1], completed: true })
    const events: Array<Event> = []
    const target = new EventTarget()
    target.addEventListener('trakio:offline-synced', event => events.push(event))
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => target.dispatchEvent(event),
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    })

    const result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 2, failed: 0, pending: 0 })
    expect(replayMock.mock.calls.map(call => (call[1] as { id: string }).id)).toEqual([first.id, second.id])
    expect(await listMutations('user-1')).toHaveLength(0)
    const snapshot = getOfflineStatusSnapshot()
    expect(snapshot.pending).toBe(0)
    expect(snapshot.failed).toBe(0)
    expect(snapshot.lastSyncedAt).toEqual(expect.any(Number))
    expect(events).toHaveLength(1)
    expect((events[0] as CustomEvent).detail).toEqual({ userId: 'user-1' })
  })

  it('keeps a mutation pending on a network error and stops until the next trigger', async () => {
    const first = await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    const second = await enqueueMutation('user-1', 'slot.complete', { ids: [1], completed: true })
    replayMock.mockRejectedValueOnce(appError('network', 'Network error. Please check your connection and try again.'))

    const result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 0, failed: 0, pending: 2 })
    expect(replayMock).toHaveBeenCalledTimes(1)
    const queued = await listMutations('user-1')
    expect(queued.map(item => item.id)).toEqual([first.id, second.id])
    expect(queued[0]).toMatchObject({ status: 'pending', attempts: 1 })
    expect(queued[0].lastError).toMatch(/Network error/)
    const snapshot = getOfflineStatusSnapshot()
    expect(snapshot.lastError).toMatch(/Network error/)
    expect(snapshot.pending).toBe(2)
    expect(snapshot.failed).toBe(0)
  })

  it('marks a permanent failure and continues replaying later mutations', async () => {
    await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    await enqueueMutation('user-1', 'slot.complete', { ids: [1], completed: true })
    replayMock
      .mockRejectedValueOnce(appError('forbidden', 'You cannot do that.'))
      .mockResolvedValueOnce(undefined)

    const result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 1, failed: 1, pending: 0 })
    const remaining = await listMutations('user-1')
    expect(remaining).toHaveLength(1)
    expect(remaining[0]).toMatchObject({ status: 'failed', attempts: 1, lastError: 'You cannot do that.' })
    expect(getOfflineStatusSnapshot().failed).toBe(1)
  })

  it('retries failed mutations through retryOfflineSync', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    setActiveOfflineUser('user-1')
    const queued = await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    await updateMutation({ ...queued, status: 'failed', attempts: 2, lastError: 'nope' })
    await refreshOfflineStatus()
    expect(getOfflineStatusSnapshot().failed).toBe(1)

    vi.stubGlobal('navigator', { onLine: true })
    const result = await retryOfflineSync()
    expect(result).toEqual({ processed: 1, failed: 0, pending: 0 })
    expect(replayMock).toHaveBeenCalledTimes(1)
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('waits on an unresolved draft exercise until the draft is published or removed', async () => {
    const draft = await createLibraryDraft('user-1', {
      name: 'Draft move', description: '', exercise_type: 'other', impact_areas: [],
      default_sets: 3, default_reps: '10', sort_order: 0,
    })
    await enqueueMutation('user-1', 'favourite.set', { exerciseId: draft.id, favourite: true })
    replayMock.mockRejectedValue(new UnresolvedTempIdError('exercise', draft.id))

    let result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 0, failed: 0, pending: 1 })
    let mutation = (await listMutations('user-1'))[0]
    expect(mutation.status).toBe('pending')
    expect(mutation.lastError).toMatch(/draft to be published/)

    await deleteLibraryDraft('user-1', draft.id)
    result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 0, failed: 1, pending: 0 })
    mutation = (await listMutations('user-1'))[0]
    expect(mutation.status).toBe('failed')
    expect(mutation.lastError).toMatch(/draft exercise was removed/)
  })

  it('waits when a dependency is later in the queue and fails when nothing creates it', async () => {
    const update = await enqueueMutation('user-1', 'slot.update', { id: -1, fields: { notes: 'x' } })
    const add = await enqueueMutation('user-1', 'slot.addMany', { entries: [{ localId: -1 }] })
    replayMock.mockImplementation(async (_userId: string, mutation: { id: string; type: string }) => {
      if (mutation.type === 'slot.update') throw new UnresolvedTempIdError('slot', -1)
      if (mutation.type === 'slot.addMany') await setTempId('user-1', 'slot', -1, 88)
    })
    const firstResult = await syncNow({ userId: 'user-1' })
    expect(firstResult).toEqual({ processed: 1, failed: 0, pending: 1 })
    const remaining = await listMutations('user-1')
    expect(remaining).toHaveLength(1)
    expect(remaining[0]).toMatchObject({ id: update.id, status: 'pending' })
    expect(remaining[0].lastError).toMatch(/earlier change to sync/)
    void add

    // Now that the mapping exists, the next sync replays the update.
    replayMock.mockImplementationOnce(async () => {
      expect(await getTempId('user-1', 'slot', -1)).toBe(88)
    })
    const secondResult = await syncNow({ userId: 'user-1' })
    expect(secondResult).toEqual({ processed: 1, failed: 0, pending: 0 })
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('marks an unresolved dependency as failed when no remaining mutation creates it', async () => {
    await enqueueMutation('user-1', 'slot.update', { id: -9, fields: { notes: 'x' } })
    replayMock.mockRejectedValueOnce(new UnresolvedTempIdError('slot', -9))
    const result = await syncNow({ userId: 'user-1' })
    expect(result).toEqual({ processed: 0, failed: 1, pending: 0 })
    const mutation = (await listMutations('user-1'))[0]
    expect(mutation.status).toBe('failed')
    expect(mutation.lastError).toMatch(/did not sync/)
  })

  it('schedules a sync after queued writes once the sync manager is started', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { onLine: true })
    startOfflineSync(null)
    setActiveOfflineUser('user-1')
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    replayMock.mockClear()

    await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    await vi.advanceTimersByTimeAsync(30)
    await flush()
    expect(replayMock).toHaveBeenCalledTimes(1)
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('starts listeners for online/focus/visibility triggers and cleans them up', async () => {
    const listeners = new Map<string, Set<() => void>>()
    const addListener = vi.fn((type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    })
    const removeListener = vi.fn((type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    })
    const documentMock = {
      visibilityState: 'hidden',
      addEventListener: addListener,
      removeEventListener: removeListener,
    }
    vi.stubGlobal('window', {
      addEventListener: addListener,
      removeEventListener: removeListener,
      dispatchEvent: vi.fn(),
    })
    vi.stubGlobal('document', documentMock)
    vi.stubGlobal('navigator', { onLine: true })

    startOfflineSync('user-2')
    await flush()
    const trigger = (type: string) => {
      for (const listener of listeners.get(type) ?? []) listener()
    }
    expect(listeners.has('online')).toBe(true)
    expect(listeners.has('offline')).toBe(true)
    expect(listeners.has('focus')).toBe(true)
    expect(listeners.has('visibilitychange')).toBe(true)

    replayMock.mockClear()
    await enqueueMutation('user-2', 'slot.addMany', { entries: [] })
    // The scheduled write sync may already be pending; trigger online and
    // visibility changes to ensure they call sync too.
    vi.stubGlobal('navigator', { onLine: false })
    trigger('offline')
    await flush()
    expect(getOfflineStatusSnapshot().online).toBe(false)
    vi.stubGlobal('navigator', { onLine: true })
    trigger('online')
    await flush()
    expect(getOfflineStatusSnapshot().online).toBe(true)
    expect(replayMock).toHaveBeenCalled()

    vi.stubGlobal('document', { ...documentMock, visibilityState: 'visible' })
    trigger('visibilitychange')
    await flush()

    stopOfflineSyncForTests()
    expect(listeners.get('online')?.size).toBe(0)
    expect(listeners.get('focus')?.size).toBe(0)
  })
})

describe('sync status lifecycle', () => {
  it('tracks user changes, notifies subscribers and clears user data on sign-out', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await setCachedValue('user-1', 'library', ['cached'])
    await setCachedValue('user-2', 'library', ['other'])
    await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    await createLibraryDraft('user-1', {
      name: 'Draft', description: '', exercise_type: 'other', impact_areas: [],
      default_sets: 3, default_reps: '10', sort_order: 0,
    })
    await getOfflineStorage().put('meta', 'user-1::seq', 1)

    const listener = vi.fn()
    const unsubscribe = subscribeOfflineStatus(listener)
    setActiveOfflineUser('user-1')
    await refreshOfflineStatus()
    expect(listener).toHaveBeenCalled()
    expect(getOfflineStatusSnapshot()).toMatchObject({
      userId: 'user-1', online: false, pending: 1, failed: 0,
      drafts: [{ localId: -1, name: 'Draft', status: 'draft' }],
    })

    await clearOfflineUserData('user-1')
    expect(getOfflineStatusSnapshot()).toMatchObject({
      userId: null, pending: 0, failed: 0, drafts: [],
    })
    expect(await getCachedValue('user-1', 'library')).toBeNull()
    expect(await listMutations('user-1')).toHaveLength(0)
    expect(await getOfflineStorage().entries('drafts', 'user-1::')).toHaveLength(0)
    expect(await getOfflineStorage().get('meta', 'user-1::seq')).toBeNull()
    expect(await getCachedValue('user-2', 'library')).toEqual(['other'])
    unsubscribe()
  })

  it('starts syncing immediately when a user becomes active online and clears snapshot on stop', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    await enqueueMutation('user-1', 'slot.addMany', { entries: [] })
    setActiveOfflineUser('user-1')
    await flush()
    expect(replayMock).toHaveBeenCalledTimes(1)
    expect(getOfflineStatusSnapshot().userId).toBe('user-1')

    stopOfflineSyncForTests()
    expect(getOfflineStatusSnapshot()).toMatchObject({
      userId: null, pending: 0, failed: 0, drafts: [], lastSyncedAt: null,
    })
  })
})
