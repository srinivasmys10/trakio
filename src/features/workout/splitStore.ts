import { useEffect } from 'react'
import { createStore, useStore } from '../../hooks/useStore'
import type { WeekSplit } from '../../lib/weekSplit'
import { cachedSplit, loadAccountSplit, saveAccountSplit, writeLocalSplit } from '../../lib/weekSplitSync'

// ─── Build-my-week split shared by every builder ─────────────────────────────
// Starts from this device's copy, then takes the account copy once per signed-in
// user. Changes apply at once, are kept on the device, and are saved to the
// account shortly after the last change.

export type SplitSyncStatus = 'device' | 'saving' | 'saved' | 'error'

interface SplitState {
  owner: string | null
  split: WeekSplit
  status: SplitSyncStatus
}

const store = createStore<SplitState>({ owner: null, split: cachedSplit(null), status: 'device' })
const SAVE_DELAY_MS = 700
// Bumped by every local change so a slower account read can never undo it.
let version = 0
let timer: ReturnType<typeof setTimeout> | null = null

function mark(owner: string, split: WeekSplit, status: SplitSyncStatus): void {
  const current = store.get()
  if (current.owner === owner && current.split === split) store.set({ ...current, status })
}

async function push(owner: string, split: WeekSplit): Promise<void> {
  try {
    await saveAccountSplit(split)
    mark(owner, split, 'saved')
  } catch {
    mark(owner, split, 'error')
  }
}

function setSplit(owner: string | null, split: WeekSplit): void {
  version += 1
  store.set(current => ({ ...current, owner, split, status: owner ? 'saving' : 'device' }))
  if (!owner) return
  writeLocalSplit(split, owner)
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void push(owner, split)
  }, SAVE_DELAY_MS)
}

export function useSavedSplit(owner: string | null) {
  const state = useStore(store)

  useEffect(() => {
    if (!owner || store.get().owner === owner) return
    store.set({ owner, split: cachedSplit(owner), status: 'device' })
    const started = version
    loadAccountSplit(owner)
      .then(result => {
        if (store.get().owner !== owner || version !== started) return
        store.set({ owner, split: result.split, status: result.upload ? 'saving' : 'saved' })
        writeLocalSplit(result.split, owner)
        // First sign-in since account sync: keep the split this device already had.
        if (result.upload) void push(owner, result.split)
      })
      .catch(() => {
        if (store.get().owner === owner && version === started) store.set(current => ({ ...current, status: 'error' }))
      })
  }, [owner])

  const mine = state.owner === owner
  return {
    split: mine ? state.split : store.get().split,
    status: mine ? state.status : 'device' as SplitSyncStatus,
    setSplit: (split: WeekSplit) => setSplit(owner, split),
  }
}
