import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays } from '../../lib/dates'
import { loadModeState, saveModeState } from '../../lib/modeState'
import { readString, writeString } from '../../lib/localStore'
import type { Json } from '../../types/supabase'
import { daysBetween } from '../marathon'

// ─── Field Lab notebook (account-backed with local cache) ────────────────────
// Everything in Field Lab is personal. The notebook is saved to the owner's
// `user_mode_state` row for mode `fieldlab` and cached under a namespaced local
// key for instant/offline reads. No experiment data is shared with anyone else.

export type Arm = 'A' | 'B'
export type ArmMode = 'weekly' | 'daily'
export type ArmTag = 'A' | 'B' | 'both'
export type LabOutcome = 'A' | 'B' | 'inconclusive'

export interface LabExperiment {
  id: string
  name: string
  hypothesis: string
  armA: string
  armB: string
  durationDays: number
  focus: string
  startDate: string
  status: 'active' | 'ended'
  endedOn: string | null
  outcome: LabOutcome | null
}

export interface LabCheckIn {
  date: string
  experimentId: string
  arm: Arm
  score: number
  note: string
}

export interface RunningTrialDef {
  id: 'consistency' | 'distance' | 'pace'
  title: string
  hypothesis: string
  measure: string
}

export const RUNNING_TRIALS: readonly RunningTrialDef[] = [
  {
    id: 'consistency',
    title: 'Consistency trial',
    hypothesis: 'Showing up beats chasing the perfect session.',
    measure: 'Real plan adherence from completed sessions.',
  },
  {
    id: 'distance',
    title: 'Distance trial',
    hypothesis: 'Steady weekly volume builds the engine.',
    measure: 'Logged kilometres against planned kilometres.',
  },
  {
    id: 'pace',
    title: 'Pace trial',
    hypothesis: 'Easy days make the hard days faster.',
    measure: 'Average logged pace across timed runs.',
  },
]

export interface LabState {
  experiments: LabExperiment[]
  activeId: string | null
  armMode: ArmMode
  checkIns: LabCheckIn[]
  /** experiment id → exercise id (string) → arm tag */
  tags: Record<string, Record<string, ArmTag>>
  /** ids from RUNNING_TRIALS switched on by the athlete */
  runningTrials: string[]
}

export const LAB_TEMPLATES: ReadonlyArray<Pick<LabExperiment, 'name' | 'hypothesis' | 'armA' | 'armB' | 'durationDays' | 'focus'>> = [
  {
    name: 'Dawn vs Dusk',
    hypothesis: 'Training in the morning leaves me with more energy through the day than training in the evening.',
    armA: 'Morning sessions',
    armB: 'Evening sessions',
    durationDays: 14,
    focus: 'Keep the exercises the same — only the time of day changes.',
  },
  {
    name: 'Heavy vs High-Rep',
    hypothesis: 'Low-rep, heavier sets build more strength than higher-rep volume for me.',
    armA: 'Heavy 5×5',
    armB: 'Volume 3×12',
    durationDays: 21,
    focus: 'Take both arms close to effort. Note how recovered you feel the next morning.',
  },
  {
    name: 'Short Daily vs Long Sessions',
    hypothesis: 'Twenty minutes every day is easier to sustain than three long sessions a week.',
    armA: '20-minute daily',
    armB: 'Full 50-minute sessions',
    durationDays: 14,
    focus: 'Keep weekly volume similar; change only how it is split across the week.',
  },
]

export const EMPTY_LAB: LabState = {
  experiments: [],
  activeId: null,
  armMode: 'weekly',
  checkIns: [],
  tags: {},
  runningTrials: [],
}

const KEY_PREFIX = 'trakio:fieldlab:v1'

export function labKey(userId: string | null): string {
  return `${KEY_PREFIX}:${userId ?? 'guest'}`
}

function pendingKey(userId: string | null): string {
  return `${labKey(userId)}:pending`
}

function hasPendingLab(userId: string | null): boolean {
  return readString(pendingKey(userId)) === '1'
}

function setPendingLab(userId: string | null, pending: boolean): void {
  if (pending) {
    writeString(pendingKey(userId), '1')
    return
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(pendingKey(userId))
  } catch { /* ignore */ }
}

export function hasLabData(state: LabState): boolean {
  return state.experiments.length > 0 || state.checkIns.length > 0 || state.runningTrials.length > 0
}

function toArm(value: unknown): Arm | null {
  return value === 'A' || value === 'B' ? value : null
}

function toTag(value: unknown): ArmTag | null {
  return value === 'A' || value === 'B' || value === 'both' ? value : null
}

function toOutcome(value: unknown): LabOutcome | null {
  return value === 'A' || value === 'B' || value === 'inconclusive' ? value : null
}

function cleanExperiment(raw: unknown): LabExperiment | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.startDate !== 'string') return null
  const duration = typeof item.durationDays === 'number' && Number.isFinite(item.durationDays)
    ? Math.min(180, Math.max(1, Math.round(item.durationDays)))
    : 14
  return {
    id: item.id,
    name: item.name.slice(0, 80),
    hypothesis: typeof item.hypothesis === 'string' ? item.hypothesis.slice(0, 400) : '',
    armA: typeof item.armA === 'string' && item.armA.trim() ? item.armA.slice(0, 60) : 'Arm A',
    armB: typeof item.armB === 'string' && item.armB.trim() ? item.armB.slice(0, 60) : 'Arm B',
    durationDays: duration,
    focus: typeof item.focus === 'string' ? item.focus.slice(0, 300) : '',
    startDate: item.startDate,
    status: item.status === 'ended' ? 'ended' : 'active',
    endedOn: typeof item.endedOn === 'string' ? item.endedOn : null,
    outcome: toOutcome(item.outcome),
  }
}

/** Parses whatever is in storage into a complete, safe LabState. */
export function sanitizeLab(raw: unknown): LabState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_LAB }
  const source = raw as Record<string, unknown>
  const experiments = Array.isArray(source.experiments)
    ? source.experiments.map(cleanExperiment).filter((item): item is LabExperiment => item !== null)
    : []
  const ids = new Set(experiments.map(item => item.id))
  const activeId = typeof source.activeId === 'string' && ids.has(source.activeId) ? source.activeId : null
  const checkIns: LabCheckIn[] = []
  if (Array.isArray(source.checkIns)) {
    for (const entry of source.checkIns) {
      if (!entry || typeof entry !== 'object') continue
      const row = entry as Record<string, unknown>
      const arm = toArm(row.arm)
      if (typeof row.date !== 'string' || typeof row.experimentId !== 'string' || !arm) continue
      if (!ids.has(row.experimentId)) continue
      const score = typeof row.score === 'number' && Number.isFinite(row.score)
        ? Math.min(5, Math.max(1, Math.round(row.score)))
        : null
      if (score === null) continue
      checkIns.push({
        date: row.date,
        experimentId: row.experimentId,
        arm,
        score,
        note: typeof row.note === 'string' ? row.note.slice(0, 400) : '',
      })
    }
  }
  const tags: Record<string, Record<string, ArmTag>> = {}
  if (source.tags && typeof source.tags === 'object') {
    for (const [expId, value] of Object.entries(source.tags as Record<string, unknown>)) {
      if (!ids.has(expId) || !value || typeof value !== 'object') continue
      const inner: Record<string, ArmTag> = {}
      for (const [exerciseId, tagValue] of Object.entries(value as Record<string, unknown>)) {
        const tag = toTag(tagValue)
        if (tag) inner[exerciseId] = tag
      }
      tags[expId] = inner
    }
  }
  const runningTrials = Array.isArray(source.runningTrials)
    ? source.runningTrials.filter((id): id is string => RUNNING_TRIALS.some(trial => trial.id === id))
    : []
  return {
    experiments,
    activeId,
    armMode: source.armMode === 'daily' ? 'daily' : 'weekly',
    checkIns,
    tags,
    runningTrials,
  }
}

export function loadLab(userId: string | null): LabState {
  try {
    if (typeof localStorage === 'undefined') return { ...EMPTY_LAB }
    const raw = localStorage.getItem(labKey(userId))
    if (!raw) return { ...EMPTY_LAB }
    return sanitizeLab(JSON.parse(raw) as unknown)
  } catch {
    return { ...EMPTY_LAB }
  }
}

export function saveLab(userId: string | null, state: LabState): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(labKey(userId), JSON.stringify(state))
  } catch {
    /* Storage can be full or blocked (private mode). The notebook still works for this visit. */
  }
}

export type UpdateLab = (updater: (previous: LabState) => LabState) => void

export function useLabState(userId: string | null): [LabState, UpdateLab] {
  // Keep the owner alongside the value so an account switch reads the new
  // user's notebook instead of carrying the previous user's state forward.
  const [snapshot, setSnapshot] = useState(() => ({ owner: userId, value: loadLab(userId) }))
  const state = snapshot.owner === userId ? snapshot.value : loadLab(userId)
  const latest = useRef(snapshot)
  const version = useRef(0)

  useEffect(() => {
    if (!userId) return
    let active = true
    const started = version.current
    const local = loadLab(userId)

    // An unsynced local notebook wins over the older server copy until it saves.
    if (hasPendingLab(userId)) {
      if (!hasLabData(local)) {
        setPendingLab(userId, false)
        return
      }
      void saveModeState(userId, 'fieldlab', local as unknown as Json)
        .then(() => { if (active && version.current === started) setPendingLab(userId, false) })
        .catch(() => { /* keep the local copy and retry next time */ })
      return () => { active = false }
    }

    void loadModeState(userId, 'fieldlab')
      .then(payload => {
        if (!active || version.current !== started) return
        if (payload !== null) {
          const remote = sanitizeLab(payload)
          saveLab(userId, remote)
          latest.current = { owner: userId, value: remote }
          setSnapshot({ owner: userId, value: remote })
          return
        }
        if (!hasLabData(local)) return
        // First load on a device with an older local-only notebook: upload it.
        setPendingLab(userId, true)
        void saveModeState(userId, 'fieldlab', local as unknown as Json)
          .then(() => { if (active && version.current === started) setPendingLab(userId, false) })
          .catch(() => { /* keep local; retry next visit */ })
      })
      .catch(() => { /* offline: keep the local notebook */ })

    return () => { active = false }
  }, [userId])

  const update = useCallback<UpdateLab>((updater) => {
    version.current += 1
    const savedVersion = version.current
    const base = latest.current.owner === userId ? latest.current.value : loadLab(userId)
    const next = updater(base)
    saveLab(userId, next)
    latest.current = { owner: userId, value: next }
    setSnapshot({ owner: userId, value: next })
    if (userId) {
      setPendingLab(userId, true)
      void saveModeState(userId, 'fieldlab', next as unknown as Json)
        .then(() => { if (version.current === savedVersion) setPendingLab(userId, false) })
        .catch(() => { /* local cache stays authoritative until the next save succeeds */ })
    }
  }, [userId])
  return [state, update]
}

// ─── Protocol maths (pure) ───────────────────────────────────────────────────

export function newExperimentId(): string {
  return `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function experimentEndDate(experiment: Pick<LabExperiment, 'startDate' | 'durationDays'>): string {
  return addDays(experiment.startDate, Math.max(0, experiment.durationDays - 1))
}

/** 1-based day of the protocol, clamped to its window. */
export function experimentDay(experiment: Pick<LabExperiment, 'startDate' | 'durationDays'>, date: string): number {
  const elapsed = daysBetween(experiment.startDate, date) + 1
  return Math.max(1, Math.min(experiment.durationDays, elapsed))
}

export function experimentFinished(experiment: Pick<LabExperiment, 'startDate' | 'durationDays'>, date: string): boolean {
  return date > experimentEndDate(experiment)
}

export function experimentNotStarted(experiment: Pick<LabExperiment, 'startDate'>, date: string): boolean {
  return date < experiment.startDate
}

/** Day 1 is arm A; weekly alternation switches every 7 days, daily every day. */
export function armForDay(day: number, mode: ArmMode): Arm {
  if (mode === 'daily') return day % 2 === 1 ? 'A' : 'B'
  return Math.floor((day - 1) / 7) % 2 === 0 ? 'A' : 'B'
}

/** Arm for any calendar date inside the experiment window, or null outside it. */
export function armForDate(
  experiment: Pick<LabExperiment, 'startDate' | 'durationDays'>,
  date: string,
  mode: ArmMode,
): Arm | null {
  if (date < experiment.startDate || date > experimentEndDate(experiment)) return null
  const day = daysBetween(experiment.startDate, date) + 1
  return armForDay(day, mode)
}

export function armLabel(experiment: Pick<LabExperiment, 'armA' | 'armB'>, arm: Arm): string {
  return arm === 'A' ? experiment.armA : experiment.armB
}

export function scoreWord(score: number): string {
  switch (score) {
    case 1: return 'Rough'
    case 2: return 'Shaky'
    case 3: return 'Baseline'
    case 4: return 'Strong'
    default: return 'Peak'
  }
}

export function outcomeLabel(outcome: LabOutcome | null, experiment: Pick<LabExperiment, 'armA' | 'armB'>): string {
  if (outcome === 'A') return `Arm A · ${experiment.armA}`
  if (outcome === 'B') return `Arm B · ${experiment.armB}`
  if (outcome === 'inconclusive') return 'Inconclusive'
  return 'No verdict yet'
}

export function activeExperiment(state: LabState): LabExperiment | null {
  if (!state.activeId) return null
  const found = state.experiments.find(item => item.id === state.activeId && item.status === 'active')
  return found ?? null
}

export function formatKm(value: number): string {
  return value.toFixed(1)
}
