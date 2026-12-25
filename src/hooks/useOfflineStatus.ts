import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  getOfflineStatusSnapshot,
  refreshOfflineStatus,
  retryOfflineSync,
  subscribeOfflineStatus,
  type OfflineStatusSnapshot,
} from '../lib/offline/sync'

export interface UseOfflineStatusResult {
  status: OfflineStatusSnapshot
  syncing: boolean
  retry: () => Promise<void>
  /** True briefly after a successful replay so the UI can show a synced note. */
  justSynced: boolean
}

const SYNCED_VISIBLE_MS = 3200

export function useOfflineStatus(): UseOfflineStatusResult {
  const status = useSyncExternalStore(
    subscribeOfflineStatus,
    getOfflineStatusSnapshot,
    getOfflineStatusSnapshot,
  )
  const lastSeenSyncedAt = useRef<number | null>(status.lastSyncedAt)
  const [justSynced, setJustSynced] = useState(false)

  useEffect(() => {
    void refreshOfflineStatus()
  }, [])

  useEffect(() => {
    const next = status.lastSyncedAt
    if (!next || next === lastSeenSyncedAt.current) return
    lastSeenSyncedAt.current = next
    const showTimer = setTimeout(() => setJustSynced(true), 0)
    const hideTimer = setTimeout(() => setJustSynced(false), SYNCED_VISIBLE_MS)
    return () => {
      clearTimeout(showTimer)
      clearTimeout(hideTimer)
    }
  }, [status.lastSyncedAt])

  const retry = useCallback(async () => {
    await retryOfflineSync()
  }, [])

  return { status, syncing: status.syncing, retry, justSynced }
}
