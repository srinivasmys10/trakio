import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryOfflineStorage, getOfflineStorage, resetOfflineStorageForTests,
  setOfflineStorageForTests, userScopedKey,
} from './storage'

beforeEach(() => {
  resetOfflineStorageForTests()
  vi.unstubAllGlobals()
})

describe('offline storage', () => {
  it('falls back to an in-memory adapter when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined)
    setOfflineStorageForTests(null)
    const storage = getOfflineStorage()
    await storage.put('cache', 'user-1::cache:favourites', [1, 2])
    await expect(storage.get('cache', 'user-1::cache:favourites')).resolves.toEqual([1, 2])
  })

  it('clones stored values so callers cannot mutate the persisted copy', async () => {
    const storage = createMemoryOfflineStorage()
    const value = { items: [1, 2] }
    await storage.put('cache', 'k', value)
    value.items.push(3)
    const loaded = await storage.get<{ items: number[] }>('cache', 'k')
    expect(loaded).toEqual({ items: [1, 2] })
    loaded!.items.push(4)
    await expect(storage.get('cache', 'k')).resolves.toEqual({ items: [1, 2] })
  })

  it('supports prefix queries, deletes, table clearing and full clearing', async () => {
    const storage = createMemoryOfflineStorage()
    await storage.put('cache', 'user-1::cache:a', 1)
    await storage.put('cache', 'user-1::cache:b', 2)
    await storage.put('cache', 'user-2::cache:a', 3)
    await storage.put('mutations', 'user-1::m1', { id: 'm1' })
    await storage.put('meta', 'user-1::seq', 4)

    const entries = await storage.entries<number>('cache', 'user-1::')
    expect(entries.map(entry => entry.value).sort()).toEqual([1, 2])

    await storage.deletePrefix('cache', 'user-1::')
    expect(await storage.entries('cache', 'user-1::')).toHaveLength(0)
    expect(await storage.entries('cache', 'user-2::')).toHaveLength(1)

    await storage.delete('cache', 'user-2::cache:a')
    expect(await storage.get('cache', 'user-2::cache:a')).toBeNull()

    await storage.clear('mutations')
    expect(await storage.get('mutations', 'user-1::m1')).toBeNull()
    await storage.clear()
    expect(await storage.entries('meta')).toHaveLength(0)
  })

  it('clearUser removes only records scoped to that user across every table', async () => {
    const storage = createMemoryOfflineStorage()
    await storage.put('cache', 'user-1::cache:a', 1)
    await storage.put('drafts', 'user-1::draft:-1', { localId: -1 })
    await storage.put('mutations', 'user-1::m1', { id: 'm1' })
    await storage.put('tempIds', 'user-1::slot:-1', 10)
    await storage.put('cache', 'user-2::cache:a', 2)
    await storage.put('cache', 'other', 3)

    await storage.clearUser('user-1')
    expect(await storage.entries('cache', 'user-1::')).toHaveLength(0)
    expect(await storage.entries('drafts', 'user-1::')).toHaveLength(0)
    expect(await storage.entries('mutations', 'user-1::')).toHaveLength(0)
    expect(await storage.entries('tempIds', 'user-1::')).toHaveLength(0)
    await expect(storage.get('cache', 'user-2::cache:a')).resolves.toBe(2)
    await expect(storage.get('cache', 'other')).resolves.toBe(3)
  })

  it('prefixes keys and isolates reset test storage', async () => {
    expect(userScopedKey('user-1', 'cache:a')).toBe('user-1::cache:a')
    await getOfflineStorage().put('cache', 'a', 1)
    resetOfflineStorageForTests()
    await expect(getOfflineStorage().get('cache', 'a')).resolves.toBeNull()
  })
})
