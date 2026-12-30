import type { StrengthSession } from '../types'
import {
  getCachedValue, patchCachedValue, removeCachedValue, setCachedValue,
} from './offline/readCache'

// ─── Strength cache helpers (Phase 2A/2C) ────────────────────────────────────
// List cache key `strength:sessions`, detail cache key `strength:session:<id>`
// (both user-scoped by the shared read cache). Replay and the data layer call
// these helpers so the open screens refresh and pending markers are local only.

export const STRENGTH_SESSIONS_CACHE_KEY = 'strength:sessions'
export const STRENGTH_SESSION_KEY_PREFIX = 'strength:session:'

export function strengthSessionCacheKey(id: string): string {
  return `${STRENGTH_SESSION_KEY_PREFIX}${id}`
}

export function sortStrengthSessions(sessions: readonly StrengthSession[]): StrengthSession[] {
  return [...sessions].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id))
}

export async function getCachedStrengthSessions(userId: string): Promise<StrengthSession[] | null> {
  return getCachedValue<StrengthSession[]>(userId, STRENGTH_SESSIONS_CACHE_KEY)
}

export async function setCachedStrengthSessions(userId: string, sessions: readonly StrengthSession[]): Promise<void> {
  await setCachedValue(userId, STRENGTH_SESSIONS_CACHE_KEY, sortStrengthSessions(sessions))
}

export async function getCachedStrengthSession(userId: string, id: string): Promise<StrengthSession | null> {
  return getCachedValue<StrengthSession>(userId, strengthSessionCacheKey(id))
}

export async function setCachedStrengthSession(userId: string, session: StrengthSession): Promise<void> {
  await setCachedValue(userId, strengthSessionCacheKey(session.id), session)
}

export async function saveStrengthSessionToCache(
  userId: string,
  session: StrengthSession,
  options: { pending?: boolean } = {},
): Promise<StrengthSession> {
  const stored: StrengthSession = options.pending
    ? { ...session, pending: true }
    : (() => {
        const { pending: _pending, ...rest } = session
        void _pending
        return rest
      })()
  await setCachedStrengthSession(userId, stored)
  await patchCachedValue<StrengthSession[]>(userId, STRENGTH_SESSIONS_CACHE_KEY, current => {
    const base = current ?? []
    return sortStrengthSessions([...base.filter(item => item.id !== stored.id), stored])
  })
  emitStrengthChanged(userId, stored.id)
  return stored
}

/** Marks a cached pending session as synced after a successful replay/save. */
export async function markStrengthSessionSynced(userId: string, session: StrengthSession): Promise<void> {
  await saveStrengthSessionToCache(userId, session)
}

export async function removeStrengthSessionFromCache(userId: string, id: string): Promise<void> {
  await removeCachedValue(userId, strengthSessionCacheKey(id))
  await patchCachedValue<StrengthSession[]>(userId, STRENGTH_SESSIONS_CACHE_KEY, current =>
    current === null ? null : current.filter(item => item.id !== id))
  emitStrengthChanged(userId, id)
}

/** Updates cached list/detail with a fresh server copy (e.g. after a stale conflict). */
export async function replaceStrengthSessionInCache(userId: string, session: StrengthSession): Promise<void> {
  await setCachedStrengthSession(userId, session)
  await patchCachedValue<StrengthSession[]>(userId, STRENGTH_SESSIONS_CACHE_KEY, current => {
    if (current === null) return null
    if (!current.some(item => item.id === session.id)) return sortStrengthSessions([...current, session])
    return sortStrengthSessions(current.map(item => item.id === session.id ? session : item))
  })
  emitStrengthChanged(userId, session.id)
}

export function emitStrengthChanged(userId: string, sessionId?: string): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('trakio:strength-changed', {
      detail: { userId, sessionId: sessionId ?? null },
    }))
  } catch {
    /* ignore */
  }
}
