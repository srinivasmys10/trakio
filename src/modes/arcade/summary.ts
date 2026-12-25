import { useEffect } from 'react'
import { summarise, type ArcadeSummary } from '../../lib/arcade'
import { syncLedger } from '../../lib/arcadeLedger'
import { toErrorMessage } from '../../lib/errors'
import { getRunningState, loadRunning } from '../../features/running/runningStore'
import { planSessions } from '../marathon'
import { createStore, useStore } from '../../hooks/useStore'

// ─── Arcade summary, rebuilt from the append-only XP ledger ─────────────────

interface ArcadeState {
  owner: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  summary: ArcadeSummary | null
}

const store = createStore<ArcadeState>({ owner: null, status: 'idle', error: null, summary: null })
let inflight: Promise<void> | null = null
let pending: { owner: string; today: string } | null = null

function activate(owner: string): void {
  store.set(state => ({
    ...(state.owner === owner ? state : { summary: null, error: null }),
    owner,
    status: state.owner === owner && state.summary ? 'ready' : 'loading',
    error: null,
  }))
}

/** Syncs missing rewards into the ledger and recomputes the summary. Calls made while one runs coalesce to the latest arguments. */
export function refreshArcade(owner: string, today: string): Promise<void> {
  if (inflight) {
    pending = { owner, today }
    activate(owner)
    return inflight
  }
  activate(owner)
  const run = async () => {
    await loadRunning(owner)
    const running = getRunningState()
    const ready = running.owner === owner && running.status === 'ready'
    const runs = ready && running.plan
      ? { planId: running.plan.id, sessions: planSessions(running.plan), done: running.done }
      : null
    const freeRuns = ready ? running.freeRuns.map(run => ({ ref: run.ref, date: run.date })) : []
    const rows = await syncLedger(runs, today, freeRuns)
    if (store.get().owner !== owner) return
    store.set({ owner, status: 'ready', error: null, summary: summarise(rows, today) })
  }
  const request = run()
    .catch((e: unknown) => {
      if (store.get().owner === owner) {
        store.set(state => ({ ...state, status: state.summary ? 'ready' : 'error', error: toErrorMessage(e, 'Could not load your Arcade XP.') }))
      }
    })
    .finally(() => {
      inflight = null
      const next = pending
      pending = null
      if (next) void refreshArcade(next.owner, next.today)
    })
  inflight = request
  return request
}

/** Calls `listener(next, previous)` whenever the signed-in user's summary changes. */
export function onSummaryChange(listener: (next: ArcadeSummary, previous: ArcadeSummary) => void): () => void {
  let last = store.get()
  return store.subscribe(() => {
    const current = store.get()
    const before = last
    last = current
    if (current.summary && before.summary && current.owner === before.owner && current.summary !== before.summary) {
      listener(current.summary, before.summary)
    }
  })
}

export function useArcadeSummary(owner: string | null, today: string) {
  const state = useStore(store)
  useEffect(() => {
    if (owner) void refreshArcade(owner, today)
  }, [owner, today])
  const mine = state.owner === owner
  return {
    summary: mine ? state.summary : null,
    error: mine ? state.error : null,
    loading: !mine || state.status === 'loading' || state.status === 'idle',
    refresh: () => (owner ? refreshArcade(owner, today) : Promise.resolve()),
  }
}
