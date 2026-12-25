import { useEffect } from 'react'
import { datedPlan, getRunningPlan } from '../../data/runningPlans'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { loadMarathonProgress, setMarathonDate } from '../../lib/marathonProgress'
import { deleteRunLog, loadRunLogs, saveRunLog, type RunLog } from '../../lib/runLogs'
import {
  addFreeRun, deleteFreeRun, loadActiveEnrollment, loadFreeRuns, startEnrollment, stopEnrollment, updateFreeRun,
  type Enrollment, type FreeRun, type FreeRunInput,
} from '../../lib/running'
import { isConnectivityError, toErrorMessage } from '../../lib/errors'
import { isBrowserOffline } from '../../lib/offline/readCache'
import { createStore, useStore } from '../../hooks/useStore'

// ─── Running state shared by the standard Running page and every mode ────────
// One active plan (optional), its progress and session logs, plus free runs.

export interface RunningState {
  owner: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  enrollment: Enrollment | null
  /** The active plan with real dates, or null when no plan is running. */
  plan: MarathonPlanDefinition | null
  validDates: ReadonlySet<string>
  done: ReadonlySet<string>
  logs: ReadonlyMap<string, RunLog>
  freeRuns: readonly FreeRun[]
}

const EMPTY: RunningState = {
  owner: null, status: 'idle', error: null, enrollment: null, plan: null,
  validDates: new Set(), done: new Set(), logs: new Map(), freeRuns: [],
}

const store = createStore<RunningState>(EMPTY)
let inflight: Promise<void> | null = null

export function getRunningState(): RunningState {
  return store.get()
}

function planFor(enrollment: Enrollment | null): { plan: MarathonPlanDefinition | null; validDates: Set<string> } {
  const template = enrollment ? getRunningPlan(enrollment.planId) : null
  if (!enrollment || !template) return { plan: null, validDates: new Set() }
  const plan = datedPlan(template, enrollment.startDate, enrollment.progressKey)
  return { plan, validDates: new Set(plan.weeks.flatMap(week => week.days.map(day => day.date))) }
}

function canUseOfflineFallback(error: unknown): boolean {
  return isBrowserOffline() || isConnectivityError(error)
}

async function loadWithOfflineFallback<T>(request: Promise<T>, fallback: T): Promise<T> {
  try {
    return await request
  } catch (error) {
    if (canUseOfflineFallback(error)) return fallback
    throw error
  }
}

async function loadPlanProgress(enrollment: Enrollment | null) {
  const { plan, validDates } = planFor(enrollment)
  if (!plan) return { plan, validDates, done: new Set<string>(), logs: new Map<string, RunLog>() }
  try {
    const [done, logs] = await Promise.all([loadMarathonProgress(plan.id, validDates), loadRunLogs(plan.id)])
    return { plan, validDates, done, logs }
  } catch (error) {
    // A plan started offline may not have progress or logs cached yet.
    if (canUseOfflineFallback(error)) {
      return { plan, validDates, done: new Set<string>(), logs: new Map<string, RunLog>() }
    }
    throw error
  }
}

export function loadRunning(owner: string, force = false): Promise<void> {
  const current = store.get()
  if (!force && current.owner === owner) {
    if (inflight) return inflight
    if (current.status === 'ready') return Promise.resolve()
  }
  store.set(state => ({ ...(state.owner === owner ? state : EMPTY), owner, status: 'loading', error: null }))
  const request = (async () => {
    const [enrollment, freeRuns] = await Promise.all([
      loadWithOfflineFallback(loadActiveEnrollment(), null),
      loadWithOfflineFallback(loadFreeRuns(), []),
    ])
    const progress = await loadPlanProgress(enrollment)
    if (store.get().owner !== owner) return
    store.set({ owner, status: 'ready', error: null, enrollment, ...progress, freeRuns })
  })()
    .catch((e: unknown) => {
      if (store.get().owner !== owner) return
      store.set(state => ({ ...state, status: 'error', error: toErrorMessage(e, 'Could not load your running.') }))
    })
    .finally(() => { if (inflight === request) inflight = null })
  inflight = request
  return request
}

function key(): string | null {
  return store.get().plan?.id ?? null
}

function patch(date: string, done: boolean, log: RunLog | null | undefined): void {
  store.set(state => {
    const nextDone = new Set(state.done)
    if (done) nextDone.add(date)
    else nextDone.delete(date)
    const nextLogs = new Map(state.logs)
    if (log === null) nextLogs.delete(date)
    else if (log) nextLogs.set(date, log)
    return { ...state, done: nextDone, logs: nextLogs }
  })
}

// ─── Plan ─────────────────────────────────────────────────────────────────────

/** Starts a prebuilt plan (archiving the current one). Earlier progress stays under its own key. */
export async function startPlan(planId: string, startDate: string): Promise<void> {
  const owner = store.get().owner
  const enrollment = await startEnrollment(planId, startDate)
  const progress = await loadPlanProgress(enrollment)
  if (store.get().owner !== owner) return
  store.set(state => ({ ...state, enrollment, ...progress }))
}

export async function stopPlan(): Promise<void> {
  await stopEnrollment()
  store.set(state => ({ ...state, enrollment: null, plan: null, validDates: new Set(), done: new Set(), logs: new Map() }))
}

/** Ticks or unticks a plan session (optimistic, rolled back on failure). Returns the new state. */
export async function toggleSession(date: string): Promise<boolean> {
  const planKey = key()
  if (!planKey || !store.get().validDates.has(date)) return false
  const wasDone = store.get().done.has(date)
  patch(date, !wasDone, undefined)
  try {
    await setMarathonDate(planKey, date, !wasDone)
    return !wasDone
  } catch (e) {
    patch(date, wasDone, undefined)
    throw e
  }
}

/** Saves distance, duration and notes for a plan session and marks it done. */
export async function logSession(date: string, value: Omit<RunLog, 'date'>): Promise<void> {
  const planKey = key()
  if (!planKey || !store.get().validDates.has(date)) return
  const saved = await saveRunLog(planKey, { date, ...value })
  if (!store.get().done.has(date)) await setMarathonDate(planKey, date, true)
  patch(date, true, saved)
}

/** Removes a session's log and unticks it. */
export async function removeSessionLog(date: string): Promise<void> {
  const planKey = key()
  if (!planKey) return
  await deleteRunLog(planKey, date)
  await setMarathonDate(planKey, date, false)
  patch(date, false, null)
}

// ─── Free runs ────────────────────────────────────────────────────────────────

function sortRuns(runs: FreeRun[]): FreeRun[] {
  return runs.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
}

export async function saveFreeRun(input: FreeRunInput, id?: number): Promise<FreeRun> {
  const saved = id === undefined ? await addFreeRun(input) : await updateFreeRun(id, input)
  store.set(state => ({ ...state, freeRuns: sortRuns([...state.freeRuns.filter(run => run.id !== saved.id), saved]) }))
  return saved
}

export async function removeFreeRun(run: FreeRun): Promise<void> {
  store.set(state => ({ ...state, freeRuns: state.freeRuns.filter(item => item.id !== run.id) }))
  try {
    await deleteFreeRun(run.id)
  } catch (e) {
    store.set(state => ({ ...state, freeRuns: sortRuns([...state.freeRuns, run]) }))
    throw e
  }
}

/** Undo for a deleted free run: re-inserts it with the same ref. */
export function restoreFreeRun(run: FreeRun): Promise<FreeRun> {
  return saveFreeRun({ date: run.date, distanceM: run.distanceM, durationS: run.durationS, notes: run.notes, ref: run.ref })
}

/** Subscribes to running state and loads it for the signed-in user. */
export function useRunningState(owner: string | null): RunningState {
  const state = useStore(store)
  useEffect(() => {
    if (owner) void loadRunning(owner)
  }, [owner])
  useEffect(() => {
    if (!owner) return
    const onSynced = () => { void loadRunning(owner, true) }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [owner])
  return state.owner === owner ? state : EMPTY
}
