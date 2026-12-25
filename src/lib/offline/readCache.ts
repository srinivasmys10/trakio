import { isDeviceOffline } from '../connectivity'
import { isConnectivityError } from '../errors'
import { getOfflineStorage, userScopedKey } from './storage'

// ─── Read-through cache (stale-while-revalidate) ─────────────────────────────
// Reads try the network first and refresh the cached copy. When the device is
// explicitly offline, or the network fails with a connectivity/timeout error,
// the last cached snapshot is served instead of failing the screen.

export interface CachedEntry<T> {
  data: T
  savedAt: number
}

export function isBrowserOffline(): boolean {
  return isDeviceOffline()
}

function cacheKey(userId: string, key: string): string {
  return userScopedKey(userId, `cache:${key}`)
}

export async function getCachedValue<T>(userId: string, key: string): Promise<T | null> {
  try {
    const entry = await getOfflineStorage().get<CachedEntry<T>>('cache', cacheKey(userId, key))
    return entry ? entry.data : null
  } catch {
    return null
  }
}

export async function getCachedEntry<T>(userId: string, key: string): Promise<CachedEntry<T> | null> {
  try {
    return await getOfflineStorage().get<CachedEntry<T>>('cache', cacheKey(userId, key))
  } catch {
    return null
  }
}

export async function setCachedValue<T>(userId: string, key: string, data: T): Promise<void> {
  try {
    await getOfflineStorage().put<CachedEntry<T>>('cache', cacheKey(userId, key), {
      data,
      savedAt: Date.now(),
    })
  } catch {
    /* cache writes are best-effort */
  }
}

export async function removeCachedValue(userId: string, key: string): Promise<void> {
  try {
    await getOfflineStorage().delete('cache', cacheKey(userId, key))
  } catch {
    /* ignore */
  }
}

/** Reads, updates and stores a cached value (returns null when absent and not created). */
export async function patchCachedValue<T>(
  userId: string,
  key: string,
  update: (current: T | null) => T | null,
): Promise<void> {
  const current = await getCachedValue<T>(userId, key)
  const next = update(current)
  if (next === null) await removeCachedValue(userId, key)
  else await setCachedValue(userId, key, next)
}

/**
 * Network-first read with stale-cache fallback.
 * - Online: runs `load`, refreshes cache, falls back to the cached copy on a
 *   connectivity/timeout failure.
 * - Offline (`navigator.onLine === false`): returns the cached copy immediately
 *   when present; otherwise still attempts `load` so tests or environments
 *   without a network stack can proceed.
 */
export async function readThroughCache<T>(
  userId: string,
  key: string,
  load: () => Promise<T>,
  options: { skipNetworkWhenCached?: boolean } = {},
): Promise<T> {
  const cached = await getCachedEntry<T>(userId, key)
  if (cached !== null && (isBrowserOffline() || options.skipNetworkWhenCached)) {
    return cached.data
  }
  try {
    const fresh = await load()
    await setCachedValue(userId, key, fresh)
    return fresh
  } catch (error) {
    if (cached !== null && isConnectivityError(error)) return cached.data
    throw error
  }
}

/**
 * Updates (or removes) cached entries whose short cache key starts with
 * `keyPrefix` for the given user. The updater returns undefined to delete.
 */
export async function patchCachedByPrefix<T>(
  userId: string,
  keyPrefix: string,
  update: (value: T, key: string) => T | undefined,
): Promise<void> {
  try {
    const storage = getOfflineStorage()
    const entries = await storage.entries<CachedEntry<T>>('cache', `${userId}::cache:${keyPrefix}`)
    for (const entry of entries) {
      const next = update(entry.value.data, entry.key)
      if (next === undefined) await storage.delete('cache', entry.key)
      else await storage.put<CachedEntry<T>>('cache', entry.key, { data: next, savedAt: Date.now() })
    }
  } catch {
    /* cache patch is best-effort */
  }
}

export async function clearUserReadCache(userId: string): Promise<void> {
  try {
    const storage = getOfflineStorage()
    await storage.deletePrefix('cache', `${userId}::`)
  } catch {
    /* ignore */
  }
}
