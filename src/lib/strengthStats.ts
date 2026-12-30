import type { ExerciseLibraryItem, StrengthSession, StrengthSet } from '../types'
import { sessionWorkingSets } from './strengthModel'

// ─── Strength analytics (Phase 2C) ───────────────────────────────────────────
// Pure functions over finished sessions. Definitions (product-rules.md):
//   * Volume counts working + drop + failure sets with a positive weight;
//     warm-up and bodyweight-only sets are excluded. reps × kg.
//   * PRs use working sets only. Heaviest working weight and best estimated
//     1RM (Epley, reps 1–12, weight > 0). Ties keep the earliest achievement.
//   * Muscle sets use structured primary (1) / secondary (0.5) metadata on
//     working sets; exercises without metadata are counted but not attributed.

export function oneRm(weightKg: number, reps: number): number | null {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return null
  if (weightKg <= 0 || reps < 1 || reps > 12 || !Number.isInteger(reps)) return null
  if (reps === 1) return weightKg
  return weightKg * (1 + reps / 30)
}

export function setVolumeKg(set: Pick<StrengthSet, 'reps' | 'weightKg' | 'setKind'>): number {
  if (set.setKind === 'warmup') return 0
  if (set.reps === null || set.weightKg === null) return 0
  if (set.reps <= 0 || set.weightKg <= 0) return 0
  return set.reps * set.weightKg
}

export function sessionVolumeKg(session: Pick<StrengthSession, 'exercises'>): number {
  let total = 0
  for (const exercise of session.exercises) {
    for (const set of exercise.sets) total += setVolumeKg(set)
  }
  return total
}

export function sessionSetCounts(session: Pick<StrengthSession, 'exercises'>): {
  total: number
  working: number
  warmup: number
  drop: number
  failure: number
} {
  let total = 0
  let working = 0
  let warmup = 0
  let drop = 0
  let failure = 0
  for (const exercise of session.exercises) {
    for (const set of exercise.sets) {
      total += 1
      if (set.setKind === 'working') working += 1
      else if (set.setKind === 'warmup') warmup += 1
      else if (set.setKind === 'drop') drop += 1
      else if (set.setKind === 'failure') failure += 1
    }
  }
  return { total, working, warmup, drop, failure }
}

export interface SessionSummary {
  exercises: number
  workingSets: number
  totalSets: number
  volumeKg: number
  durationSec: number
}

export function summarizeSession(session: Pick<StrengthSession, 'exercises' | 'durationSec'>): SessionSummary {
  const counts = sessionSetCounts(session)
  return {
    exercises: session.exercises.length,
    workingSets: counts.working,
    totalSets: counts.total,
    volumeKg: sessionVolumeKg(session),
    durationSec: session.durationSec,
  }
}

export interface SessionTotals extends SessionSummary {
  sessions: number
  activeDays: number
}

export function totalStats(sessions: readonly StrengthSession[]): SessionTotals {
  let workingSets = 0
  let totalSets = 0
  let volumeKg = 0
  let durationSec = 0
  let exercises = 0
  const days = new Set<string>()
  for (const session of sessions) {
    const counts = sessionSetCounts(session)
    workingSets += counts.working
    totalSets += counts.total
    volumeKg += sessionVolumeKg(session)
    durationSec += session.durationSec
    exercises += session.exercises.length
    days.add(session.localDate)
  }
  return {
    sessions: sessions.length,
    activeDays: days.size,
    exercises,
    workingSets,
    totalSets,
    volumeKg,
    durationSec,
  }
}

export interface ExercisePR {
  exerciseId: number
  exerciseName: string
  heaviestWeightKg: number | null
  heaviestReps: number | null
  heaviestSessionId: string | null
  heaviestDate: string | null
  bestE1Rm: number | null
  bestE1RmWeightKg: number | null
  bestE1RmReps: number | null
  bestE1RmSessionId: string | null
  bestE1RmDate: string | null
}

interface SessionLike {
  id: string
  localDate: string
  startedAt: string
}

function compareChronological(a: SessionLike, b: SessionLike): number {
  return a.startedAt.localeCompare(b.startedAt) || a.localDate.localeCompare(b.localDate) || a.id.localeCompare(b.id)
}

/** Heaviest working weight and best estimated 1RM per exercise. */
export function computePRs(sessions: readonly StrengthSession[]): ExercisePR[] {
  const ordered = [...sessions].sort(compareChronological)
  const records = new Map<number, ExercisePR>()
  for (const session of ordered) {
    for (const exercise of session.exercises) {
      let record = records.get(exercise.exerciseId)
      if (!record) {
        record = {
          exerciseId: exercise.exerciseId,
          exerciseName: exercise.exerciseName,
          heaviestWeightKg: null,
          heaviestReps: null,
          heaviestSessionId: null,
          heaviestDate: null,
          bestE1Rm: null,
          bestE1RmWeightKg: null,
          bestE1RmReps: null,
          bestE1RmSessionId: null,
          bestE1RmDate: null,
        }
        records.set(exercise.exerciseId, record)
      }
      // Latest snapshot name wins for display, while old sessions keep their own snapshot.
      record.exerciseName = exercise.exerciseName
      for (const set of exercise.sets) {
        if (set.setKind !== 'working') continue
        if (set.weightKg === null || set.weightKg <= 0 || set.reps === null) continue
        // Strictly greater keeps the earliest achievement on ties (sessions are oldest first).
        if (record.heaviestWeightKg === null || set.weightKg > record.heaviestWeightKg) {
          record.heaviestWeightKg = set.weightKg
          record.heaviestReps = set.reps
          record.heaviestSessionId = session.id
          record.heaviestDate = session.localDate
        }
        const estimate = oneRm(set.weightKg, set.reps)
        if (estimate !== null && (record.bestE1Rm === null || estimate > record.bestE1Rm)) {
          record.bestE1Rm = estimate
          record.bestE1RmWeightKg = set.weightKg
          record.bestE1RmReps = set.reps
          record.bestE1RmSessionId = session.id
          record.bestE1RmDate = session.localDate
        }
      }
    }
  }
  return [...records.values()].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName))
}

export function prForExercise(sessions: readonly StrengthSession[], exerciseId: number): ExercisePR | null {
  return computePRs(sessions).find(pr => pr.exerciseId === exerciseId) ?? null
}

export interface SessionPRFlags {
  heaviestWeight: boolean
  bestE1Rm: boolean
}

/** Whether a session holds the current heaviest / best e1RM for an exercise. */
export function sessionPRFlags(sessions: readonly StrengthSession[], sessionId: string): Map<number, SessionPRFlags> {
  const result = new Map<number, SessionPRFlags>()
  for (const pr of computePRs(sessions)) {
    result.set(pr.exerciseId, {
      heaviestWeight: pr.heaviestSessionId === sessionId,
      bestE1Rm: pr.bestE1RmSessionId === sessionId,
    })
  }
  return result
}

export interface PreviousExerciseHint {
  sessionId: string
  date: string
  exerciseName: string
  sets: Array<{ reps: number | null; weightKg: number | null; setKind: StrengthSet['setKind']; rpe: number | null }>
  heaviestWeightKg: number | null
  bestE1Rm: number | null
}

/** Most recent prior performance of an exercise for the editor helper. */
export function previousExerciseHint(
  sessions: readonly StrengthSession[],
  exerciseId: number,
  excludeSessionId?: string,
): PreviousExerciseHint | null {
  const ordered = [...sessions]
    .filter(session => !excludeSessionId || session.id !== excludeSessionId)
    .sort((a, b) => compareChronological(b, a))
  for (const session of ordered) {
    const exercise = session.exercises.find(item => item.exerciseId === exerciseId)
    if (!exercise) continue
    let heaviest: number | null = null
    let bestE1Rm: number | null = null
    for (const set of exercise.sets) {
      if (set.setKind !== 'working' || set.weightKg === null || set.weightKg <= 0) continue
      if (heaviest === null || set.weightKg > heaviest) heaviest = set.weightKg
      if (set.reps !== null) {
        const estimate = oneRm(set.weightKg, set.reps)
        if (estimate !== null && (bestE1Rm === null || estimate > bestE1Rm)) bestE1Rm = estimate
      }
    }
    return {
      sessionId: session.id,
      date: session.localDate,
      exerciseName: exercise.exerciseName,
      sets: exercise.sets.map(set => ({
        reps: set.reps,
        weightKg: set.weightKg,
        setKind: set.setKind,
        rpe: set.rpe,
      })),
      heaviestWeightKg: heaviest,
      bestE1Rm,
    }
  }
  return null
}

export interface MuscleSetCount {
  muscle: string
  sets: number
}

/** Weighted working sets per muscle group: primary 1, secondary 0.5. */
export function muscleSets(
  sessions: readonly StrengthSession[],
  exercisesById: ReadonlyMap<number, Pick<ExerciseLibraryItem, 'primary_muscles' | 'secondary_muscles'>>,
): MuscleSetCount[] {
  const totals = new Map<string, number>()
  for (const session of sessions) {
    for (const exercise of session.exercises) {
      const working = exercise.sets.filter(set => set.setKind === 'working').length
      if (working === 0) continue
      const meta = exercisesById.get(exercise.exerciseId)
      const primary = meta?.primary_muscles ?? []
      const secondary = meta?.secondary_muscles ?? []
      for (const muscle of new Set(primary)) {
        totals.set(muscle, (totals.get(muscle) ?? 0) + working)
      }
      for (const muscle of new Set(secondary)) {
        if (primary.includes(muscle)) continue
        totals.set(muscle, (totals.get(muscle) ?? 0) + working * 0.5)
      }
    }
  }
  return [...totals.entries()]
    .map(([muscle, sets]) => ({ muscle, sets }))
    .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle))
}

export interface TrendPoint {
  date: string
  volumeKg: number
  workingSets: number
  durationSec: number
  sessions: number
}

/** Per-day volume/set trend, oldest first. */
export function trendSeries(sessions: readonly StrengthSession[]): TrendPoint[] {
  const byDate = new Map<string, TrendPoint>()
  for (const session of sessions) {
    const existing = byDate.get(session.localDate) ?? {
      date: session.localDate,
      volumeKg: 0,
      workingSets: 0,
      durationSec: 0,
      sessions: 0,
    }
    existing.volumeKg += sessionVolumeKg(session)
    existing.workingSets += sessionWorkingSets(session)
    existing.durationSec += session.durationSec
    existing.sessions += 1
    byDate.set(session.localDate, existing)
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Ratio of a lift (or bodyweight) to bodyweight, e.g. 1.25 for 100 kg / 80 kg. */
export function relativeStrength(liftKg: number | null, bodyweightKg: number | null): number | null {
  if (liftKg === null || bodyweightKg === null) return null
  if (!Number.isFinite(liftKg) || !Number.isFinite(bodyweightKg)) return null
  if (liftKg <= 0 || bodyweightKg <= 0) return null
  return liftKg / bodyweightKg
}

export function formatRelativeStrength(value: number | null): string {
  if (value === null) return '—'
  return `${value.toFixed(2)}× bodyweight`
}
