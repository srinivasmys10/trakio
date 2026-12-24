import { WEEKDAYS, type ExerciseLibraryItem, type Weekday } from '../types'
import type { MarathonPlanDefinition, SessionType } from '../data/marathonPlan'
import { canonicalMuscle } from './muscles'
import { addDays } from './dates'
import { BUILD_FOCUSES, buildFocusLabel, buildWorkout, newBuildSeed, type BuildFocusId } from './workoutBuilder'

// ─── Week split builder (pure) ────────────────────────────────────────────────
// A split gives each day of the week its own focus (up to two) and exercise
// count. Picks are made day by day with the workout builder; variety across the
// week comes from passing the other days' picks as usage. Everything here is
// deterministic for given seeds, so the preview and the saved slots match.

export const MAX_FOCUSES_PER_DAY = 2
export const MIN_DAY_COUNT = 1
export const MAX_DAY_COUNT = 12
export const DEFAULT_DAY_COUNT = 5

export interface DaySpec {
  enabled: boolean
  /** 1–2 focuses; with two, the count is split between them. */
  focuses: BuildFocusId[]
  count: number
}

export type WeekSplit = Record<Weekday, DaySpec>

/** One previewed exercise and the focus it was picked for. */
export interface WeekPick {
  exerciseId: number
  focus: BuildFocusId
}

export type WeekPicks = Record<Weekday, WeekPick[]>

export interface SplitPreset {
  id: string
  label: string
  description: string
  /** Days that train and their focuses; other days are off. */
  days: Partial<Record<Weekday, BuildFocusId[]>>
}

export const SPLIT_PRESETS: readonly SplitPreset[] = [
  {
    id: 'five-day',
    label: 'Five-day split',
    description: 'Chest, legs, biceps & pull, shoulders & push, full body & core',
    days: {
      Monday: ['chest', 'upper_body'],
      Tuesday: ['lower_body'],
      Wednesday: ['biceps', 'pull'],
      Thursday: ['shoulders', 'push'],
      Friday: ['full_body', 'core'],
    },
  },
  {
    id: 'ppl',
    label: 'Push / Pull / Legs',
    description: 'Push, pull, legs, then push and pull again',
    days: { Monday: ['push'], Tuesday: ['pull'], Wednesday: ['lower_body'], Thursday: ['push'], Friday: ['pull'] },
  },
  {
    id: 'upper-lower',
    label: 'Upper / Lower',
    description: 'Four days, Wednesday off',
    days: { Monday: ['upper_body'], Tuesday: ['lower_body'], Thursday: ['upper_body'], Friday: ['lower_body'] },
  },
  {
    id: 'full-body-3',
    label: 'Full body ×3',
    description: 'Monday, Wednesday and Friday, rest between',
    days: { Monday: ['full_body'], Wednesday: ['full_body'], Friday: ['full_body'] },
  },
]

/** Focus a day gets when it is switched on but the preset leaves it off. */
const OFF_DAY_FOCUS: Record<Weekday, BuildFocusId> = {
  Monday: 'full_body', Tuesday: 'full_body', Wednesday: 'full_body', Thursday: 'full_body',
  Friday: 'full_body', Saturday: 'cardio', Sunday: 'core',
}

const FOCUS_IDS = new Set<string>(BUILD_FOCUSES.map(focus => focus.id))

export function splitFromPreset(preset: SplitPreset, count = DEFAULT_DAY_COUNT): WeekSplit {
  const split = {} as WeekSplit
  for (const day of WEEKDAYS) {
    const focuses = preset.days[day]
    split[day] = focuses
      ? { enabled: true, focuses: [...focuses], count }
      : { enabled: false, focuses: [OFF_DAY_FOCUS[day]], count: Math.min(count, 4) }
  }
  return split
}

export const DEFAULT_SPLIT: WeekSplit = splitFromPreset(SPLIT_PRESETS[0])

/** The preset whose training days and focuses match the split (counts ignored), or null. */
export function matchingPreset(split: WeekSplit): SplitPreset | null {
  return SPLIT_PRESETS.find(preset => WEEKDAYS.every(day => {
    const want = preset.days[day]
    const spec = split[day]
    if (!want) return !spec.enabled
    return spec.enabled && spec.focuses.length === want.length && spec.focuses.every((f, i) => f === want[i])
  })) ?? null
}

/** Short label for a day's focuses, e.g. "Chest + Upper Body". */
export function dayFocusLabel(spec: DaySpec): string {
  return spec.focuses.map(buildFocusLabel).join(' + ')
}

// ─── Persistence ─────────────────────────────────────────────────────────────

export function serializeSplit(split: WeekSplit): string {
  return JSON.stringify({ v: 1, days: split })
}

/** Reads a stored split; anything malformed returns null so the default is used. */
export function parseSplit(raw: string | null): WeekSplit | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const { v, days } = parsed as { v?: unknown; days?: unknown }
    if (v !== 1 || !days || typeof days !== 'object') return null
    const split = {} as WeekSplit
    for (const day of WEEKDAYS) {
      const entry = (days as Record<string, unknown>)[day]
      if (!entry || typeof entry !== 'object') return null
      const { enabled, focuses, count } = entry as { enabled?: unknown; focuses?: unknown; count?: unknown }
      if (typeof enabled !== 'boolean' || !Array.isArray(focuses) || typeof count !== 'number') return null
      const clean = focuses.filter((f): f is BuildFocusId => typeof f === 'string' && FOCUS_IDS.has(f))
      const unique = [...new Set(clean)].slice(0, MAX_FOCUSES_PER_DAY)
      if (unique.length === 0) return null
      split[day] = { enabled, focuses: unique, count: clampCount(count) }
    }
    return split
  } catch {
    return null
  }
}

export function clampCount(count: number): number {
  if (!Number.isFinite(count)) return DEFAULT_DAY_COUNT
  return Math.min(MAX_DAY_COUNT, Math.max(MIN_DAY_COUNT, Math.round(count)))
}

// ─── Picking ──────────────────────────────────────────────────────────────────

export interface WeekBuildContext {
  exercises: readonly ExerciseLibraryItem[]
  /** Exercise ids already planned on each day; never picked again for that day. */
  existingByDay: Partial<Record<Weekday, readonly number[]>>
  recentlyDone?: ReadonlyMap<number, string>
}

export function emptyPicks(): WeekPicks {
  const picks = {} as WeekPicks
  for (const day of WEEKDAYS) picks[day] = []
  return picks
}

/** How a day's count is shared between its focuses: 5 → [3, 2]. */
export function focusShares(count: number, focusCount: number): number[] {
  if (focusCount <= 1) return [count]
  const first = Math.ceil(count / 2)
  return [first, count - first]
}

/** Usage counts from every day except `skip`, including what is already planned. */
function usageExcept(ctx: WeekBuildContext, picks: WeekPicks, skip: Weekday | null): Map<number, number> {
  const usage = new Map<number, number>()
  const bump = (id: number) => usage.set(id, (usage.get(id) ?? 0) + 1)
  for (const day of WEEKDAYS) {
    if (day === skip) continue
    for (const id of ctx.existingByDay[day] ?? []) bump(id)
    for (const pick of picks[day]) bump(pick.exerciseId)
  }
  return usage
}

/** Picks for one day. `exclude` ids are never picked (used for swaps). */
export function buildDayPicks(
  ctx: WeekBuildContext,
  day: Weekday,
  spec: DaySpec,
  seed: number,
  usage: ReadonlyMap<number, number>,
  exclude: Iterable<number> = [],
): WeekPick[] {
  if (!spec.enabled || spec.focuses.length === 0) return []
  const exercises = [...ctx.exercises]
  const taken = new Set<number>([...(ctx.existingByDay[day] ?? []), ...exclude])
  const picks: WeekPick[] = []
  const take = (focus: BuildFocusId, limit: number, salt: number) => {
    if (limit <= 0) return
    const found = buildWorkout(exercises, focus, {
      existingIds: taken, limit, usage, seed: seed + salt, recentlyDone: ctx.recentlyDone,
    })
    for (const ex of found) {
      taken.add(ex.id)
      picks.push({ exerciseId: ex.id, focus })
    }
  }
  const shares = focusShares(spec.count, spec.focuses.length)
  spec.focuses.forEach((focus, i) => take(focus, shares[i], i))
  // If one focus ran out of exercises, fill the rest from the others.
  spec.focuses.forEach((focus, i) => take(focus, spec.count - picks.length, 10 + i))
  return picks
}

/** A fresh seed for every day. Call from event handlers or a lazy state initializer. */
export function newWeekSeeds(): Record<Weekday, number> {
  const seeds = {} as Record<Weekday, number>
  for (const day of WEEKDAYS) seeds[day] = newBuildSeed()
  return seeds
}

/** Picks for the whole week, Monday first, avoiding repeats across days where possible. */
export function buildWeekPicks(ctx: WeekBuildContext, split: WeekSplit, seeds: Record<Weekday, number>): WeekPicks {
  const picks = emptyPicks()
  for (const day of WEEKDAYS) {
    picks[day] = buildDayPicks(ctx, day, split[day], seeds[day], usageExcept(ctx, picks, day))
  }
  return picks
}

/** Rebuilds one day (after a shuffle or a change to its focus or count); other days stay as they are. */
export function rebuildDay(ctx: WeekBuildContext, split: WeekSplit, picks: WeekPicks, day: Weekday, seed: number): WeekPicks {
  return { ...picks, [day]: buildDayPicks(ctx, day, split[day], seed, usageExcept(ctx, picks, day)) }
}

/**
 * Replaces one pick with the next best exercise for the same focus (then the
 * day's other focus). `rejected` are ids already swapped out of this day, so
 * repeated swaps walk through new options. Returns null when there is nothing
 * else to offer.
 */
export function swapPick(
  ctx: WeekBuildContext,
  split: WeekSplit,
  picks: WeekPicks,
  day: Weekday,
  index: number,
  seed: number,
  rejected: Iterable<number> = [],
): WeekPicks | null {
  const current = picks[day][index]
  if (!current) return null
  const spec = split[day]
  const usage = usageExcept(ctx, picks, day)
  const sameDay = picks[day].map(pick => pick.exerciseId)
  const otherDays = WEEKDAYS.filter(d => d !== day).flatMap(d => picks[d].map(pick => pick.exerciseId))
  const base = new Set<number>([...(ctx.existingByDay[day] ?? []), ...sameDay, ...rejected])
  const focuses = [current.focus, ...spec.focuses.filter(f => f !== current.focus)]
  // First try something not used anywhere this week, then allow repeats from other days.
  for (const excluded of [new Set([...base, ...otherDays]), base]) {
    for (const focus of focuses) {
      const [next] = buildWorkout([...ctx.exercises], focus, {
        existingIds: excluded, limit: 1, usage, seed, recentlyDone: ctx.recentlyDone,
      })
      if (next) {
        const dayPicks = [...picks[day]]
        dayPicks[index] = { exerciseId: next.id, focus }
        return { ...picks, [day]: dayPicks }
      }
    }
  }
  return null
}

/** Swaps two days' plans (focus, count, on/off and picks). */
export function swapDays(split: WeekSplit, picks: WeekPicks, a: Weekday, b: Weekday): { split: WeekSplit; picks: WeekPicks } {
  return {
    split: { ...split, [a]: split[b], [b]: split[a] },
    picks: { ...picks, [a]: picks[b], [b]: picks[a] },
  }
}

/** What will be added: picks minus anything already on that day, days with nothing dropped. */
export function picksToAdd(ctx: WeekBuildContext, picks: WeekPicks): Array<{ weekday: Weekday; exerciseIds: number[] }> {
  return WEEKDAYS.map(day => {
    const existing = new Set(ctx.existingByDay[day] ?? [])
    const ids = [...new Set(picks[day].map(pick => pick.exerciseId))].filter(id => !existing.has(id))
    return { weekday: day, exerciseIds: ids }
  }).filter(entry => entry.exerciseIds.length > 0)
}

// ─── Muscle overlap ───────────────────────────────────────────────────────────

export type MuscleGroup = 'Chest' | 'Back' | 'Shoulders' | 'Biceps' | 'Triceps' | 'Legs' | 'Core'

const GROUP_OF: Record<string, MuscleGroup> = {
  chest: 'Chest', shoulders: 'Shoulders', triceps: 'Triceps', biceps: 'Biceps',
  back: 'Back', lats: 'Back', traps: 'Back', 'upper back': 'Back',
  quads: 'Legs', hamstrings: 'Legs', glutes: 'Legs', calves: 'Legs', adductors: 'Legs', 'hip flexors': 'Legs',
  core: 'Core', obliques: 'Core', 'lower back': 'Core',
}

/** A muscle group counts as "worked" on a day from this score (primary mover 1, others 0.5). */
export const WORKED_SCORE = 1.5

/** Score per muscle group for a day's exercises. */
export function groupLoad(exercises: readonly Pick<ExerciseLibraryItem, 'impact_areas'>[]): Map<MuscleGroup, number> {
  const load = new Map<MuscleGroup, number>()
  for (const ex of exercises) {
    const seen = new Set<MuscleGroup>()
    ex.impact_areas.forEach((area, i) => {
      const muscle = canonicalMuscle(area)
      const group = muscle ? GROUP_OF[muscle] : undefined
      if (!group || seen.has(group)) return
      seen.add(group)
      load.set(group, (load.get(group) ?? 0) + (i === 0 ? 1 : 0.5))
    })
  }
  return load
}

export function workedGroups(exercises: readonly Pick<ExerciseLibraryItem, 'impact_areas'>[]): MuscleGroup[] {
  return [...groupLoad(exercises)].filter(([, score]) => score >= WORKED_SCORE).map(([group]) => group)
}

/** Exercises that will be on each day: what is planned already plus the picks. */
export function dayExercises(ctx: WeekBuildContext, picks: WeekPicks): Record<Weekday, ExerciseLibraryItem[]> {
  const byId = new Map(ctx.exercises.map(ex => [ex.id, ex]))
  const out = {} as Record<Weekday, ExerciseLibraryItem[]>
  for (const day of WEEKDAYS) {
    const ids = [...new Set([...(ctx.existingByDay[day] ?? []), ...picks[day].map(pick => pick.exerciseId)])]
    out[day] = ids.map(id => byId.get(id)).filter((ex): ex is ExerciseLibraryItem => ex !== undefined)
  }
  return out
}

export interface OverlapWarning {
  first: Weekday
  second: Weekday
  groups: MuscleGroup[]
}

/** Back-to-back days that both work the same muscle group. At least one of the two must have new picks. */
export function overlapWarnings(ctx: WeekBuildContext, picks: WeekPicks): OverlapWarning[] {
  const byDay = dayExercises(ctx, picks)
  const warnings: OverlapWarning[] = []
  for (let i = 0; i < WEEKDAYS.length - 1; i++) {
    const first = WEEKDAYS[i]
    const second = WEEKDAYS[i + 1]
    if (picks[first].length === 0 && picks[second].length === 0) continue
    const a = new Set(workedGroups(byDay[first]))
    const shared = workedGroups(byDay[second]).filter(group => a.has(group))
    if (shared.length > 0) warnings.push({ first, second, groups: shared })
  }
  return warnings
}

// ─── Running-aware ────────────────────────────────────────────────────────────

const HARD_RUNS = new Set<SessionType>(['tempo', 'intervals', 'race'])
const LONG_RUNS = new Set<SessionType>(['long'])

export interface PlannedRun {
  type: SessionType
  title: string
}

/** The plan's run on each date from Monday of `weekStart` to the following Monday (8 days). */
export function runsAround(plan: MarathonPlanDefinition | null, weekStart: string): Map<string, PlannedRun> {
  const runs = new Map<string, PlannedRun>()
  if (!plan) return runs
  const end = addDays(weekStart, 7)
  for (const week of plan.weeks) {
    for (const day of week.days) {
      if (day.date < weekStart || day.date > end || day.session.type === 'rest') continue
      runs.set(day.date, { type: day.session.type, title: day.session.title })
    }
  }
  return runs
}

function isDemanding(run: PlannedRun | undefined): boolean {
  return !!run && (HARD_RUNS.has(run.type) || LONG_RUNS.has(run.type))
}

export interface RunConflict {
  day: Weekday
  /** Planned run that clashes, and whether it is the same day or the next. */
  run: PlannedRun
  when: 'same day' | 'next day'
  /** A day to swap with that clears the clash, if there is one. */
  swapWith: Weekday | null
}

function legsHeavy(exercises: readonly ExerciseLibraryItem[]): boolean {
  return (groupLoad(exercises).get('Legs') ?? 0) >= WORKED_SCORE
}

function clashAt(dayIndex: number, weekStart: string, runs: ReadonlyMap<string, PlannedRun>): { run: PlannedRun; when: RunConflict['when'] } | null {
  const date = addDays(weekStart, dayIndex)
  const same = runs.get(date)
  if (isDemanding(same)) return { run: same as PlannedRun, when: 'same day' }
  const next = runs.get(addDays(date, 1))
  if (isDemanding(next)) return { run: next as PlannedRun, when: 'next day' }
  return null
}

/**
 * Heavy leg days (from new picks) that fall on, or the day before, a long run
 * or a hard session in the running plan. Each comes with the nearest day to
 * swap with that clears it without moving the clash elsewhere.
 */
export function runConflicts(
  ctx: WeekBuildContext,
  picks: WeekPicks,
  plan: MarathonPlanDefinition | null,
  weekStart: string,
): RunConflict[] {
  const runs = runsAround(plan, weekStart)
  if (runs.size === 0) return []
  const byId = new Map(ctx.exercises.map(ex => [ex.id, ex]))
  const lookup = (ids: readonly number[]) => ids.map(id => byId.get(id)).filter((ex): ex is ExerciseLibraryItem => !!ex)
  const existing = (day: Weekday) => ctx.existingByDay[day] ?? []
  const picked = (day: Weekday) => picks[day].map(pick => pick.exerciseId)

  const conflicts: RunConflict[] = []
  WEEKDAYS.forEach((day, index) => {
    if (picks[day].length === 0) return
    if (!legsHeavy(lookup([...existing(day), ...picked(day)]))) return
    const clash = clashAt(index, weekStart, runs)
    if (!clash) return
    // Nearest other day where the legs work would not clash, and whose own plan would not clash here.
    const candidates = WEEKDAYS
      .map((other, otherIndex) => ({ other, otherIndex, distance: Math.abs(otherIndex - index) }))
      .filter(({ other }) => other !== day)
      .sort((a, b) => a.distance - b.distance || b.otherIndex - a.otherIndex)
    let swapWith: Weekday | null = null
    for (const { other, otherIndex } of candidates) {
      const legsThere = legsHeavy(lookup([...existing(other), ...picked(day)]))
      const theirsHere = legsHeavy(lookup([...existing(day), ...picked(other)]))
      if (legsThere && clashAt(otherIndex, weekStart, runs)) continue
      if (theirsHere) continue
      swapWith = other
      break
    }
    conflicts.push({ day, run: clash.run, when: clash.when, swapWith })
  })
  return conflicts
}
