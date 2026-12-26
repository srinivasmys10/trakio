import { useEffect } from 'react'
import { datedPlan, getRunningPlan } from '../../data/runningPlans'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { loadMarathonProgress, setMarathonDate } from '../../lib/marathonProgress'
import { deleteRunLog, loadRunLogs, saveRunLog, type RunLog } from '../../lib/runLogs'
import {
  addFreeRun, deleteFreeRun, loadActiveEnrollment, loadFreeRuns, startEnrollment, stopEnrollment, updateFreeRun,
  type Enrollment, type FreeRun, type FreeRunInput,
} from '../../lib/running'
import {
  deleteRunActivity, loadPendingRichFreeRuns, loadRunActivityIndex, restoreRunActivity, updateRunActivityDetails,
  type RunActivityBackup, type RunActivitySummary,
} from '../../lib/runActivities'
import type { RunActivity, RunActivityDetails } from '../../lib/running/activityRecord'
import { isConnectivityError, toErrorMessage } from '../../lib/errors'
import { isBrowserOffline } from '../../lib/offline/readCache'
import { createStore, useStore } from '../../hooks/useStore'
import { notifyHealthSync } from '../../lib/native/healthConnect'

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
  /** GPS-recorded or imported runs, keyed by activity id (= their free run's ref). */
  activities: ReadonlyMap<string, RunActivitySummary>
}

const EMPTY: RunningState = {
  owner: null, status: 'idle', error: null, enrollment: null, plan: null,
  validDates: new Set(), done: new Set(), logs: new Map(), freeRuns: [], activities: new Map(),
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
    const [enrollment, serverRuns, activities, pending] = await Promise.all([
      loadWithOfflineFallback(loadActiveEnrollment(), null),
      loadWithOfflineFallback(loadFreeRuns(), []),
      loadRichRuns(),
      loadPendingRichFreeRuns().catch(() => []),
    ])
    const progress = await loadPlanProgress(enrollment)
    if (store.get().owner !== owner) return
    // A recorded run whose upload is still queued is not in the server list yet.
    const refs = new Set(serverRuns.map(run => run.ref))
    const freeRuns = sortRuns([...serverRuns, ...pending.filter(run => !refs.has(run.ref))])
    store.set({ owner, status: 'ready', error: null, enrollment, ...progress, freeRuns, activities })
  })()
    .catch((e: unknown) => {
      if (store.get().owner !== owner) return
      store.set(state => ({ ...state, status: 'error', error: toErrorMessage(e, 'Could not load your running.') }))
    })
    .finally(() => { if (inflight === request) inflight = null })
  inflight = request
  return request
}

/**
 * Rich runs never block the Running page: any failure (offline with no cache,
 * or the run-activities migration not applied yet) just means no detail links.
 */
async function loadRichRuns(): Promise<Map<string, RunActivitySummary>> {
  try {
    return new Map((await loadRunActivityIndex()).map(summary => [summary.id, summary]))
  } catch {
    return new Map()
  }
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

function isRichRun(run: Pick<FreeRun, 'ref'>): boolean {
  return store.get().activities.has(run.ref)
}

function summaryOf(activity: RunActivity): RunActivitySummary {
  return {
    id: activity.id, activityType: activity.activityType, title: activity.title, startedAt: activity.startedAt,
    localDate: activity.localDate, distanceM: activity.distanceM, movingS: activity.movingS,
    source: activity.source, hasRoute: activity.hasRoute,
  }
}

function withActivity(activities: ReadonlyMap<string, RunActivitySummary>, summary: RunActivitySummary | null, removeId?: string) {
  const next = new Map(activities)
  if (removeId) next.delete(removeId)
  if (summary) next.set(summary.id, summary)
  return next
}

export async function saveFreeRun(input: FreeRunInput, id?: number): Promise<FreeRun> {
  const existing = id === undefined ? undefined : store.get().freeRuns.find(run => run.id === id)
  if (existing && isRichRun(existing)) {
    // A recorded run's time, distance and date are measured: the run form may only change its notes.
    await updateRichRunDetails(existing.ref, { notes: input.notes })
    return store.get().freeRuns.find(run => run.ref === existing.ref) ?? { ...existing, notes: input.notes }
  }
  const saved = id === undefined ? await addFreeRun(input) : await updateFreeRun(id, input)
  store.set(state => ({ ...state, freeRuns: sortRuns([...state.freeRuns.filter(run => run.id !== saved.id), saved]) }))
  return saved
}

/** Backups of deleted rich runs, for Undo (kept for this session only). */
const richBackups = new Map<string, RunActivityBackup>()

export async function removeFreeRun(run: FreeRun): Promise<void> {
  if (isRichRun(run)) {
    await deleteRichRun(run.ref)
    return
  }
  store.set(state => ({ ...state, freeRuns: state.freeRuns.filter(item => item.id !== run.id) }))
  try {
    await deleteFreeRun(run.id)
  } catch (e) {
    store.set(state => ({ ...state, freeRuns: sortRuns([...state.freeRuns, run]) }))
    throw e
  }
}

/** Undo for a deleted free run: re-inserts it with the same ref (a recorded run comes back with its route). */
export function restoreFreeRun(run: FreeRun): Promise<FreeRun> {
  if (richBackups.has(run.ref)) return undoDeleteRichRun(run.ref).then(restored => restored ?? run)
  return saveFreeRun({ activityType: run.activityType, date: run.date, distanceM: run.distanceM, durationS: run.durationS, notes: run.notes, ref: run.ref })
}

// ─── Rich (recorded / imported) runs ──────────────────────────────────────────

/** Deletes a recorded run everywhere (activity, route, run-list entry). Undo with `undoDeleteRichRun`. */
export async function deleteRichRun(activityId: string): Promise<void> {
  const before = store.get()
  store.set(state => ({
    ...state,
    freeRuns: state.freeRuns.filter(item => item.ref !== activityId),
    activities: withActivity(state.activities, null, activityId),
  }))
  try {
    const backup = await deleteRunActivity(activityId)
    if (backup) richBackups.set(activityId, backup)
    notifyHealthSync({ kind: 'deleted', activityId })
    void import('../../lib/running/effortIndex').then(m => m.forgetRunEfforts(activityId)).catch(() => undefined)
  } catch (e) {
    if (store.get().owner === before.owner) {
      store.set(state => ({ ...state, freeRuns: before.freeRuns, activities: before.activities }))
    }
    throw e
  }
}

/** Restores a recorded run deleted in this session, with its route. Null when there is nothing to restore. */
export async function undoDeleteRichRun(activityId: string): Promise<FreeRun | null> {
  const backup = richBackups.get(activityId)
  if (!backup) return null
  const activity = await restoreRunActivity(backup)
  richBackups.delete(activityId)
  notifyHealthSync({ kind: 'saved', activityId })
  const pending = await loadPendingRichFreeRuns().catch(() => [])
  const freeRun = pending.find(run => run.ref === activityId) ?? null
  store.set(state => ({
    ...state,
    freeRuns: freeRun ? sortRuns([...state.freeRuns.filter(run => run.ref !== activityId), freeRun]) : state.freeRuns,
    activities: withActivity(state.activities, summaryOf(activity)),
  }))
  return freeRun
}

/** Edits a recorded run's title, notes or effort and keeps the run list in step. */
export async function updateRichRunDetails(activityId: string, details: Partial<RunActivityDetails>): Promise<RunActivity> {
  const updated = await updateRunActivityDetails(activityId, details)
  notifyHealthSync({ kind: 'edited', activityId })
  store.set(state => ({
    ...state,
    freeRuns: state.freeRuns.map(run => (run.ref === activityId ? { ...run, notes: updated.notes } : run)),
    activities: state.activities.has(activityId) ? withActivity(state.activities, summaryOf(updated)) : state.activities,
  }))
  return updated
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
