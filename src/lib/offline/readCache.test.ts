import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appError } from '../errors'
import {
  clearUserReadCache, getCachedEntry, getCachedValue, isBrowserOffline, patchCachedByPrefix,
  patchCachedValue, readThroughCache, removeCachedValue, setCachedValue,
} from './readCache'
import { resetOfflineStorageForTests } from './storage'

beforeEach(() => {
  resetOfflineStorageForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('offline read cache', () => {
  it('reads, patches and removes cached values', async () => {
    expect(await getCachedValue('user-1', 'library')).toBeNull()
    await setCachedValue('user-1', 'library', [{ id: 1 }])
    await expect(getCachedValue('user-1', 'library')).resolves.toEqual([{ id: 1 }])
    expect((await getCachedEntry<unknown[]>('user-1', 'library'))?.savedAt).toEqual(expect.any(Number))

    await patchCachedValue<{ id: number }[]>('user-1', 'library', current => [...(current ?? []), { id: 2 }])
    await expect(getCachedValue('user-1', 'library')).resolves.toEqual([{ id: 1 }, { id: 2 }])

    await patchCachedValue('user-1', 'library', () => null)
    await expect(getCachedValue('user-1', 'library')).resolves.toBeNull()

    await setCachedValue('user-1', 'key', 'value')
    await removeCachedValue('user-1', 'key')
    await expect(getCachedValue('user-1', 'key')).resolves.toBeNull()
  })

  it('falls back to the cached snapshot when offline without calling the network', async () => {
    await setCachedValue('user-1', 'library', ['cached'])
    vi.stubGlobal('navigator', { onLine: false })
    expect(isBrowserOffline()).toBe(true)
    const loader = vi.fn(async () => ['fresh'])

    const result = await readThroughCache('user-1', 'library', loader)
    expect(result).toEqual(['cached'])
    expect(loader).not.toHaveBeenCalled()
  })

  it('still calls the loader offline when nothing is cached', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const loader = vi.fn(async () => ['fresh'])
    await expect(readThroughCache('user-1', 'library', loader)).resolves.toEqual(['fresh'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('refreshes the cache online and serves stale data on a connectivity failure', async () => {
    await setCachedValue('user-1', 'library', ['old'])
    const online = await readThroughCache('user-1', 'library', async () => ['new'])
    expect(online).toEqual(['new'])
    await expect(getCachedValue('user-1', 'library')).resolves.toEqual(['new'])

    const offlineFallback = await readThroughCache(
      'user-1',
      'library',
      async () => { throw new TypeError('Failed to fetch') },
    )
    expect(offlineFallback).toEqual(['new'])

    const timeoutFallback = await readThroughCache(
      'user-1',
      'library',
      async () => { throw appError('timeout', 'Timed out') },
    )
    expect(timeoutFallback).toEqual(['new'])
  })

  it('rethrows permanent errors even when a cache entry exists', async () => {
    await setCachedValue('user-1', 'library', ['old'])
    const error = appError('forbidden', 'Nope')
    await expect(readThroughCache('user-1', 'library', async () => { throw error })).rejects.toBe(error)
    await expect(readThroughCache('user-1', 'other', async () => { throw new TypeError('Failed to fetch') }))
      .rejects.toThrow('Failed to fetch')
  })

  it('can skip the network when a cache entry exists', async () => {
    await setCachedValue('user-1', 'library', ['cached'])
    const loader = vi.fn(async () => ['fresh'])
    await expect(readThroughCache('user-1', 'library', loader, { skipNetworkWhenCached: true }))
      .resolves.toEqual(['cached'])
    expect(loader).not.toHaveBeenCalled()
  })

  it('patches or deletes cached entries by key prefix and clears a user cache', async () => {
    await setCachedValue('user-1', 'runlogs:plan-a', [{ date: '2026-01-01' }])
    await setCachedValue('user-1', 'runlogs:plan-b', [{ date: '2026-01-02' }])
    await setCachedValue('user-1', 'favourites', [1])

    await patchCachedByPrefix<{ date: string }[]>('user-1', 'runlogs:', (value, key) => {
      if (key.endsWith('plan-b')) return undefined
      return [...value, { date: '2026-01-03' }]
    })
    await expect(getCachedValue('user-1', 'runlogs:plan-a')).resolves.toEqual([
      { date: '2026-01-01' }, { date: '2026-01-03' },
    ])
    await expect(getCachedValue('user-1', 'runlogs:plan-b')).resolves.toBeNull()

    await clearUserReadCache('user-1')
    await expect(getCachedValue('user-1', 'favourites')).resolves.toBeNull()
  })

  it('detects browser offline state safely', () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(isBrowserOffline()).toBe(true)
    vi.stubGlobal('navigator', { onLine: true })
    expect(isBrowserOffline()).toBe(false)
  })
})
