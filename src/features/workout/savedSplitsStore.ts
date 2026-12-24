import { useEffect } from 'react'
import { createStore, useStore } from '../../hooks/useStore'
import { toErrorMessage } from '../../lib/errors'
import type { WeekSplit } from '../../lib/weekSplit'
import {
  createSavedSplit, deleteSavedSplit, loadSavedSplits, sortSaved, updateSavedSplit, type SavedSplit,
} from '../../lib/savedSplits'

// ─── Saved splits shared by every week builder ───────────────────────────────

interface SavedState {
  owner: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  splits: SavedSplit[]
}

const EMPTY: SavedState = { owner: null, status: 'idle', error: null, splits: [] }
const store = createStore<SavedState>(EMPTY)

function load(owner: string): void {
  store.set({ owner, status: 'loading', error: null, splits: [] })
  loadSavedSplits()
    .then(splits => { if (store.get().owner === owner) store.set({ owner, status: 'ready', error: null, splits }) })
    .catch(e => {
      if (store.get().owner === owner) store.set({ owner, status: 'error', error: toErrorMessage(e, 'Could not load your saved splits.'), splits: [] })
    })
}

function patch(owner: string, fn: (splits: SavedSplit[]) => SavedSplit[]): void {
  const current = store.get()
  if (current.owner === owner) store.set({ ...current, splits: sortSaved(fn(current.splits)) })
}

export function useSavedSplits(owner: string | null) {
  const state = useStore(store)
  useEffect(() => {
    if (owner && store.get().owner !== owner) load(owner)
  }, [owner])
  const mine = state.owner === owner ? state : EMPTY

  return {
    splits: mine.splits,
    loading: mine.status === 'loading' || (owner !== null && mine.status === 'idle'),
    error: mine.error,
    retry: () => { if (owner) load(owner) },

    async create(name: string, split: WeekSplit): Promise<SavedSplit> {
      if (!owner) throw new Error('Sign in to save splits.')
      const saved = await createSavedSplit(name, split)
      patch(owner, splits => [...splits.filter(item => item.id !== saved.id), saved])
      return saved
    },

    async update(id: string, change: { name?: string; split?: WeekSplit }): Promise<void> {
      if (!owner) return
      const before = store.get().splits.find(item => item.id === id)
      if (!before) return
      const after = { ...before, name: change.name?.trim() ?? before.name, split: change.split ?? before.split }
      patch(owner, splits => splits.map(item => (item.id === id ? after : item)))
      try {
        await updateSavedSplit(id, change)
      } catch (e) {
        patch(owner, splits => splits.map(item => (item.id === id ? before : item)))
        throw e
      }
    },

    /** Removes a split; resolves to the removed split so the caller can offer Undo. */
    async remove(id: string): Promise<SavedSplit | null> {
      if (!owner) return null
      const before = store.get().splits.find(item => item.id === id) ?? null
      if (!before) return null
      patch(owner, splits => splits.filter(item => item.id !== id))
      try {
        await deleteSavedSplit(id)
        return before
      } catch (e) {
        patch(owner, splits => [...splits, before])
        throw e
      }
    },

    async restore(saved: SavedSplit): Promise<void> {
      if (!owner) return
      const back = await createSavedSplit(saved.name, saved.split, saved.id)
      patch(owner, splits => [...splits.filter(item => item.id !== back.id), back])
    },
  }
}

export type SavedSplitsState = ReturnType<typeof useSavedSplits>
