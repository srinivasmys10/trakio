import { getOfflineStorage, userScopedKey } from './storage'

// ─── Local temp IDs and their server mappings ─────────────────────────────────
// Optimistic rows use negative integer IDs. Once a queued write or draft
// publish lands on the server, the mapping lets dependent operations resolve
// the real ID (including after a reload).

export type TempEntity = 'slot' | 'exercise' | 'run' | 'enrollment'

export class UnresolvedTempIdError extends Error {
  readonly entity: TempEntity
  readonly localId: number

  constructor(entity: TempEntity, localId: number) {
    super(`Waiting for local ${entity} ${localId} to sync`)
    this.name = 'UnresolvedTempIdError'
    this.entity = entity
    this.localId = localId
  }
}

const seqChains = new Map<string, Promise<unknown>>()

function userKey(userId: string, suffix: string): string {
  return userScopedKey(userId, suffix)
}

/** Allocates a unique negative ID for a user. Concurrent calls are serialized. */
export function nextLocalId(userId: string): Promise<number> {
  const previous = seqChains.get(userId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(async () => {
    const storage = getOfflineStorage()
    const key = userKey(userId, 'seq')
    const current = (await storage.get<number>('meta', key)) ?? 0
    const value = Number.isFinite(current) && current > 0 ? Math.floor(current) : 0
    const seq = value + 1
    await storage.put('meta', key, seq)
    return -seq
  })
  seqChains.set(userId, next)
  void next.finally(() => {
    if (seqChains.get(userId) === next) seqChains.delete(userId)
  })
  return next as Promise<number>
}

function tempKey(userId: string, entity: TempEntity, localId: number): string {
  return userKey(userId, `${entity}:${localId}`)
}

export async function setTempId(
  userId: string,
  entity: TempEntity,
  localId: number,
  serverId: number,
): Promise<void> {
  if (localId >= 0) return
  await getOfflineStorage().put('tempIds', tempKey(userId, entity, localId), serverId)
}

export async function getTempId(
  userId: string,
  entity: TempEntity,
  localId: number,
): Promise<number | null> {
  if (localId >= 0) return localId
  const value = await getOfflineStorage().get<number>('tempIds', tempKey(userId, entity, localId))
  return typeof value === 'number' && value > 0 ? value : null
}

/** Resolves a possibly-temporary ID; throws when a negative ID has not synced yet. */
export async function resolveTempId(
  userId: string,
  entity: TempEntity,
  id: number,
): Promise<number> {
  if (id >= 0) return id
  const mapped = await getTempId(userId, entity, id)
  if (mapped !== null) return mapped
  throw new UnresolvedTempIdError(entity, id)
}

export async function clearTempIds(userId: string): Promise<void> {
  await getOfflineStorage().deletePrefix('tempIds', `${userId}::`)
}
