import { getOfflineStorage, userScopedKey } from './storage'

// ─── Offline mutation queue ───────────────────────────────────────────────────
// Core planner writes are appended here when the device is offline or a write
// fails with a connectivity/timeout error. Each mutation carries a stable
// client ID that replay uses for idempotent writes.

export type MutationStatus = 'pending' | 'failed'

/** Bump when the persisted mutation envelope or payload contracts change. */
export const OFFLINE_MUTATION_SCHEMA_VERSION = 1

export interface OfflineMutation<T = unknown> {
  id: string
  userId: string
  type: string
  payload: T
  createdAt: number
  attempts: number
  status: MutationStatus
  lastError?: string
  schemaVersion?: number
}

type QueueEvent = 'added' | 'changed'
const listeners = new Set<(event: QueueEvent) => void>()

export function subscribeOfflineQueue(listener: (event?: QueueEvent) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyOfflineQueue(event: QueueEvent = 'changed'): void {
  for (const listener of [...listeners]) listener(event)
}

export function newMutationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* fall through */
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function mutationKey(userId: string, id: string): string {
  return userScopedKey(userId, id)
}

export async function enqueueMutation<T>(
  userId: string,
  type: string,
  payload: T,
  presetId?: string,
): Promise<OfflineMutation<T>> {
  const storage = getOfflineStorage()
  const orderKey = userScopedKey(userId, 'queue-order')
  const last = (await storage.get<number>('meta', orderKey)) ?? 0
  const createdAt = Math.max(Date.now(), typeof last === 'number' && Number.isFinite(last) ? last + 1 : 0)
  const mutation: OfflineMutation<T> = {
    id: presetId ?? newMutationId(),
    userId,
    type,
    payload,
    createdAt,
    attempts: 0,
    status: 'pending',
    schemaVersion: OFFLINE_MUTATION_SCHEMA_VERSION,
  }
  await storage.put('meta', orderKey, createdAt)
  await storage.put('mutations', mutationKey(userId, mutation.id), mutation)
  notifyOfflineQueue('added')
  return mutation
}

function isOfflineMutation(value: unknown): value is OfflineMutation {
  if (!value || typeof value !== 'object') return false
  const mutation = value as Record<string, unknown>
  return typeof mutation.id === 'string' && mutation.id.length > 0
    && typeof mutation.userId === 'string' && mutation.userId.length > 0
    && typeof mutation.type === 'string' && mutation.type.length > 0
    && typeof mutation.createdAt === 'number' && Number.isFinite(mutation.createdAt)
    && typeof mutation.attempts === 'number' && Number.isFinite(mutation.attempts) && mutation.attempts >= 0
    && (mutation.status === 'pending' || mutation.status === 'failed')
    && (mutation.lastError === undefined || typeof mutation.lastError === 'string')
    && (mutation.schemaVersion === undefined || (typeof mutation.schemaVersion === 'number' && Number.isInteger(mutation.schemaVersion)))
}

export async function listMutations(userId: string): Promise<OfflineMutation[]> {
  const entries = await getOfflineStorage().entries<OfflineMutation>('mutations', `${userId}::`)
  return entries
    .map(entry => entry.value)
    .filter((mutation): mutation is OfflineMutation => isOfflineMutation(mutation) && mutation.userId === userId)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

export async function getMutation(userId: string, id: string): Promise<OfflineMutation | null> {
  return getOfflineStorage().get<OfflineMutation>('mutations', mutationKey(userId, id))
}

export async function updateMutation(mutation: OfflineMutation): Promise<void> {
  await getOfflineStorage().put('mutations', mutationKey(mutation.userId, mutation.id), mutation)
  notifyOfflineQueue()
}

export async function removeMutation(userId: string, id: string): Promise<void> {
  await getOfflineStorage().delete('mutations', mutationKey(userId, id))
  notifyOfflineQueue()
}

export async function clearMutations(userId: string): Promise<void> {
  await getOfflineStorage().deletePrefix('mutations', `${userId}::`)
  notifyOfflineQueue()
}

/** Moves failed mutations back to pending so the next sync retries them. */
export async function retryFailedMutations(userId: string): Promise<number> {
  const mutations = await listMutations(userId)
  let count = 0
  for (const mutation of mutations) {
    if (mutation.status !== 'failed') continue
    await updateMutation({ ...mutation, status: 'pending', attempts: 0, lastError: undefined })
    count += 1
  }
  return count
}

export async function clearOfflineQueue(userId: string): Promise<void> {
  await clearMutations(userId)
}
