import { addDays } from '../../lib/dates'
import type { ExerciseType } from '../../types'
import type { CanonicalMuscle } from '../muscles'

// Pure recovery model for Gauge. Everything is explainable from the three
// check-in taps plus real training load; storage helpers stay in the mode.

export type GaugeLevel = 1 | 2 | 3
export type GaugeFactorKey = 'sleep' | 'energy' | 'freshness'

export interface GaugeCheckIn {
  date: string
  sleep: GaugeLevel
  energy: GaugeLevel
  freshness: GaugeLevel
}

export type GaugeDraft = Partial<Record<GaugeFactorKey, GaugeLevel>>

export const GAUGE_FACTORS: ReadonlyArray<{
  key: GaugeFactorKey
  label: string
  question: string
  options: ReadonlyArray<{ value: GaugeLevel; label: string }>
}> = [
  {
    key: 'sleep', label: 'Sleep', question: 'How did you sleep?',
    options: [{ value: 1, label: 'Rough' }, { value: 2, label: 'OK' }, { value: 3, label: 'Deep' }],
  },
  {
    key: 'energy', label: 'Energy', question: 'Energy right now?',
    options: [{ value: 1, label: 'Flat' }, { value: 2, label: 'Steady' }, { value: 3, label: 'Bright' }],
  },
  {
    key: 'freshness', label: 'Freshness', question: 'How do your muscles feel?',
    options: [{ value: 1, label: 'Sore' }, { value: 2, label: 'Tender' }, { value: 3, label: 'Fresh' }],
  },
]

export type VerdictKey = 'proceed' | 'trim' | 'swap' | 'rest'
export type VerdictTone = 'green' | 'amber' | 'coral' | 'red'

export interface LoadFactors {
  recentActiveDays: number
  plannedSets: number
  strain: number
}

export interface GaugeVerdict {
  key: VerdictKey
  label: string
  score: number
  summary: string
  advice: string
  tone: VerdictTone
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function isLevel(value: unknown): value is GaugeLevel {
  return value === 1 || value === 2 || value === 3
}

/** Count active training days in the previous `lookback` days (default 3). */
export function recentTrainingDays(
  days: ReadonlyArray<{ date: string; count: number }>,
  today: string,
  lookback = 3,
): number {
  const dateSet = new Set<string>()
  for (let offset = 1; offset <= lookback; offset++) dateSet.add(addDays(today, -offset))
  return days.filter(day => day.count > 0 && dateSet.has(day.date)).length
}

/** Today's planned sets create a small additional strain on top of recent days. */
export function loadFactors(recentActiveDays: number, plannedSets: number): LoadFactors {
  const active = clamp(Math.round(recentActiveDays), 0, 7)
  const sets = Math.max(0, Math.round(plannedSets))
  const strain = Math.min(24, active * 3 + Math.floor(sets / 5) * 2)
  return { recentActiveDays: active, plannedSets: sets, strain }
}

export function computeReadiness(checkIn: GaugeCheckIn | null, factors: LoadFactors): GaugeVerdict | null {
  if (!checkIn) return null
  const base = 30 + (checkIn.sleep + checkIn.energy + checkIn.freshness - 3) * 10
  const score = clamp(Math.round(base - factors.strain), 0, 100)
  if (score >= 65) {
    return {
      key: 'proceed', label: 'Proceed', score, tone: 'green',
      summary: 'Green board. Your recovery covers today’s plan.',
      advice: 'Run the session as written and keep the rest of the week steady.',
    }
  }
  if (score >= 46) {
    return {
      key: 'trim', label: 'Trim', score, tone: 'amber',
      summary: 'Amber board. You have some capacity, not the full dose.',
      advice: 'Keep the main work. Drop the last accessory or trim a set.',
    }
  }
  if (score >= 30) {
    return {
      key: 'swap', label: 'Swap', score, tone: 'coral',
      summary: 'Coral board. Today asks for more than you have in the tank.',
      advice: 'Move the heaviest lift to a lighter day, or swap in easy mobility.',
    }
  }
  return {
    key: 'rest', label: 'Rest', score, tone: 'red',
    summary: 'Red board. Recovery is the training today.',
    advice: 'Skip the hard work. Walk, stretch gently and protect tonight’s sleep.',
  }
}

export function completeCheckIn(draft: GaugeDraft, date: string): GaugeCheckIn | null {
  if (!isLevel(draft.sleep) || !isLevel(draft.energy) || !isLevel(draft.freshness)) return null
  return { date, sleep: draft.sleep, energy: draft.energy, freshness: draft.freshness }
}

export function checkInProgress(draft: GaugeDraft): number {
  return (['sleep', 'energy', 'freshness'] as const).filter(key => isLevel(draft[key])).length
}

// ─── Device-local check-ins ─────────────────────────────────────────────────

export type GaugeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function checkInStorageKey(userId: string | null, date: string): string {
  return `trakio:gauge:checkin:${userId ?? 'guest'}:${date}`
}

export function readCheckIn(storage: GaugeStorage | null, userId: string | null, date: string): GaugeCheckIn | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(checkInStorageKey(userId, date))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (record.date !== date) return null
    if (!isLevel(record.sleep) || !isLevel(record.energy) || !isLevel(record.freshness)) return null
    return { date, sleep: record.sleep, energy: record.energy, freshness: record.freshness }
  } catch {
    return null
  }
}

export function writeCheckIn(storage: GaugeStorage | null, userId: string | null, checkIn: GaugeCheckIn): void {
  if (!storage) return
  try {
    storage.setItem(checkInStorageKey(userId, checkIn.date), JSON.stringify(checkIn))
  } catch {
    // Private mode or full storage: the check-in still works for this visit.
  }
}

export function removeCheckIn(storage: GaugeStorage | null, userId: string | null, date: string): void {
  if (!storage) return
  try {
    storage.removeItem(checkInStorageKey(userId, date))
  } catch {
    // Ignore.
  }
}

// ─── Recovery Shelf grouping ────────────────────────────────────────────────

export type RecoveryTier = 'ready' | 'light' | 'park'
export const RECOVERY_TIERS: readonly RecoveryTier[] = ['ready', 'light', 'park']

export const RECOVERY_TIER_LABELS: Record<RecoveryTier, string> = {
  ready: 'Ready now',
  light: 'Light dose',
  park: 'Park for later',
}

export type ExerciseDemand = 'low' | 'medium' | 'high'

export interface TierExercise {
  exerciseType: ExerciseType
  muscles: readonly CanonicalMuscle[]
}

export function exerciseDemand(exercise: TierExercise): ExerciseDemand {
  switch (exercise.exerciseType) {
    case 'flexibility':
    case 'core':
    case 'other':
      return 'low'
    case 'cardio':
      return 'medium'
    case 'full_body':
      return 'high'
    case 'upper_body':
    case 'lower_body':
      return exercise.muscles.some(muscle => ['forearms', 'calves', 'core', 'obliques'].includes(muscle)) ? 'medium' : 'high'
    default:
      return 'medium'
  }
}

export function recoveryTier(exercise: TierExercise, verdict: VerdictKey | null): RecoveryTier {
  const demand = exerciseDemand(exercise)
  if (verdict === null || verdict === 'proceed') return 'ready'
  if (verdict === 'trim') return demand === 'low' ? 'ready' : 'light'
  if (verdict === 'swap') return demand === 'low' ? 'ready' : demand === 'medium' ? 'light' : 'park'
  return demand === 'low' ? 'ready' : 'park'
}

export function tierRank(tier: RecoveryTier): number {
  return RECOVERY_TIERS.indexOf(tier)
}

// ─── Week rebalancing ───────────────────────────────────────────────────────

export interface BalanceDay {
  date: string
  weekday: string
  sets: number
  complete: boolean
}

export interface RebalanceSuggestion {
  fromDate: string
  toDate: string
  fromWeekday: string
  toWeekday: string
  fromSets: number
  toSets: number
  difference: number
}

/**
 * One gentle weekly rebalance: move work from the heaviest open day to the
 * lightest one, but only when there is a meaningful gap (2+ sets).
 */
export function suggestRebalance(days: readonly BalanceDay[]): RebalanceSuggestion | null {
  if (days.length < 2) return null
  const sources = days.filter(day => !day.complete && day.sets > 0).sort((a, b) => b.sets - a.sets || a.date.localeCompare(b.date))
  for (const from of sources) {
    const targets = days
      .filter(day => day.date !== from.date && !day.complete)
      .sort((a, b) => a.sets - b.sets || a.date.localeCompare(b.date))
    const to = targets[0]
    if (!to) continue
    const difference = from.sets - to.sets
    if (difference >= 2) {
      return {
        fromDate: from.date,
        toDate: to.date,
        fromWeekday: from.weekday,
        toWeekday: to.weekday,
        fromSets: from.sets,
        toSets: to.sets,
        difference,
      }
    }
  }
  return null
}

/** Scale labels used by the check-in UI. */
export function factorScale(key: GaugeFactorKey): ReadonlyArray<{ value: GaugeLevel; label: string }> {
  return GAUGE_FACTORS.find(factor => factor.key === key)?.options ?? []
}

export const SHELF_DESCRIPTIONS: Record<RecoveryTier, string> = {
  ready: 'Low systemic cost — safe to train around today’s plan.',
  light: 'Useful work, but keep the dose small and stop with reps in reserve.',
  park: 'Heavy or high-fatigue — park it until the gauge climbs back.',
}

// ─── Run stress ──────────────────────────────────────────────────────────────

export interface RunStressInput {
  distanceM?: number | null
  durationS?: number | null
}

export interface RunStressReading {
  score: number
  level: 'low' | 'steady' | 'elevated' | 'overloaded'
  label: string
  tone: VerdictTone
  runs: number
  km: number
  longestKm: number
  summary: string
  advice: string
}

export function runStress(entries: readonly RunStressInput[]): RunStressReading {
  let km = 0
  let longestKm = 0
  let score = 0
  let measured = 0
  for (const entry of entries) {
    const entryKm = Math.max(0, (entry.distanceM ?? 0) / 1000)
    const durationS = Math.max(0, entry.durationS ?? 0)
    if (entryKm === 0 && durationS === 0) continue
    measured += 1
    km += entryKm
    longestKm = Math.max(longestKm, entryKm)
    let intensity = 1
    if (entryKm > 0 && durationS > 0) {
      const pace = durationS / entryKm
      if (pace < 290) intensity = 1.4
      else if (pace < 345) intensity = 1.18
      else if (pace > 430) intensity = 0.9
    }
    score += entryKm * 3.6 * intensity + (entryKm === 0 ? (durationS / 3600) * 6 : 0)
  }
  score = clamp(Math.round(score + measured * 2), 0, 100)
  const roundedKm = Math.round(km * 10) / 10
  const roundedLongest = Math.round(longestKm * 10) / 10
  if (score < 28) {
    return {
      score, level: 'low', label: 'Low stress', tone: 'green', runs: measured, km: roundedKm, longestKm: roundedLongest,
      summary: 'Legs have room for the work ahead.',
      advice: 'Follow the plan as written and keep the easy runs truly easy.',
    }
  }
  if (score < 54) {
    return {
      score, level: 'steady', label: 'Steady load', tone: 'green', runs: measured, km: roundedKm, longestKm: roundedLongest,
      summary: 'A normal training week is sitting in your legs.',
      advice: 'Keep the next easy run conversational and protect sleep tonight.',
    }
  }
  if (score < 76) {
    return {
      score, level: 'elevated', label: 'Elevated load', tone: 'amber', runs: measured, km: roundedKm, longestKm: roundedLongest,
      summary: 'Recent running is stacking up faster than recovery.',
      advice: 'Trim the next quality session: shorter reps, one less interval, or an easy replacement.',
    }
  }
  return {
    score, level: 'overloaded', label: 'Overloaded', tone: 'red', runs: measured, km: roundedKm, longestKm: roundedLongest,
    summary: 'Running load is high for this week — recovery is the priority.',
    advice: 'Drop the next hard run to an easy jog or rest, and keep anything you do short.',
  }
}
