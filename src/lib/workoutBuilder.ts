import type { ExerciseLibraryItem } from '../types'
import { addDays, localISO } from './dates'
import { exerciseMuscles, exercisePrimaryMuscles } from './exerciseMetadata'

// ─── Workout builder ──────────────────────────────────────────────────────────
// Deterministic, pure exercise selection for the "Build my day/week" actions.
// A focus maps to a mix of the typed exercise category and the free-form
// `impact_areas` tags users assign in the library.

export type BuildFocusId =
  | 'full_body'
  | 'upper_body'
  | 'lower_body'
  | 'biceps'
  | 'triceps'
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'core'
  | 'cardio'
  | 'push'
  | 'pull'

export interface BuildFocus {
  id: BuildFocusId
  label: string
  icon: string
  limit: number
}

export const BUILD_FOCUSES: readonly BuildFocus[] = [
  { id: 'full_body',  label: 'Full Body',  icon: 'spark', limit: 5 },
  { id: 'upper_body', label: 'Upper Body', icon: 'workout', limit: 4 },
  { id: 'lower_body', label: 'Lower Body', icon: 'running', limit: 4 },
  { id: 'biceps',     label: 'Biceps',     icon: 'workout', limit: 3 },
  { id: 'triceps',    label: 'Triceps',    icon: 'workout', limit: 3 },
  { id: 'chest',      label: 'Chest',      icon: 'heart', limit: 3 },
  { id: 'back',       label: 'Back',       icon: 'arrow-left', limit: 3 },
  { id: 'shoulders',  label: 'Shoulders',  icon: 'workout', limit: 3 },
  { id: 'core',       label: 'Core',       icon: 'target', limit: 3 },
  { id: 'cardio',     label: 'Cardio',     icon: 'running', limit: 3 },
  { id: 'push',       label: 'Push',       icon: 'workout', limit: 4 },
  { id: 'pull',       label: 'Pull',       icon: 'swap', limit: 4 },
]

const UPPER_AREAS = new Set([
  'chest', 'pecs', 'shoulders', 'delts', 'deltoids', 'back', 'lats', 'traps',
  'biceps', 'triceps', 'forearms', 'arms',
])
const LOWER_AREAS = new Set([
  'glutes', 'quads', 'quadriceps', 'hamstrings', 'calves', 'hip flexors',
  'adductors', 'abductors', 'legs',
])
const CORE_AREAS = new Set(['core', 'abs', 'abdominals', 'obliques', 'lower back'])
/** Pushing muscles: chest, front of the shoulders, triceps. */
const PUSH_AREAS = ['chest', 'pecs', 'shoulders', 'delts', 'deltoids', 'triceps']
/** Pulling muscles: back and biceps. */
const PULL_AREAS = ['back', 'lats', 'traps', 'upper back', 'rhomboids', 'biceps', 'forearms']

const AREA_ORDER = [
  'chest', 'shoulders', 'delts', 'back', 'lats', 'traps', 'biceps', 'triceps', 'forearms',
  'core', 'abs', 'obliques', 'lower back', 'glutes', 'quads', 'hamstrings', 'calves', 'hip flexors',
]
const AREA_RANK = new Map(AREA_ORDER.map((area, i) => [area, i]))

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/[_-]+/g, ' ')

const areasOf = (ex: ExerciseLibraryItem): string[] =>
  exerciseMuscles(ex).map(normalize).filter(Boolean)

const primaryAreaOf = (ex: ExerciseLibraryItem): string =>
  normalize(exercisePrimaryMuscles(ex)[0] ?? '')

function matchesFocus(ex: ExerciseLibraryItem, focus: BuildFocusId): boolean {
  const areas = areasOf(ex)
  const hasArea = (set: Set<string>) => areas.some(a => set.has(a))
  switch (focus) {
    case 'full_body':
      return (
        ex.exercise_type === 'full_body' ||
        ex.exercise_type === 'upper_body' ||
        ex.exercise_type === 'lower_body' ||
        ex.exercise_type === 'core' ||
        ex.exercise_type === 'cardio' ||
        hasArea(UPPER_AREAS) || hasArea(LOWER_AREAS) || hasArea(CORE_AREAS)
      )
    case 'upper_body':
      return ex.exercise_type === 'upper_body' || hasArea(UPPER_AREAS)
    case 'lower_body':
      return ex.exercise_type === 'lower_body' || hasArea(LOWER_AREAS)
    case 'biceps':
      return areas.some(a => a === 'biceps' || a === 'arms')
    case 'triceps':
      return areas.some(a => a === 'triceps' || a === 'arms')
    case 'chest':
      return areas.some(a => a === 'chest' || a === 'pecs')
    case 'back':
      return areas.some(a => a === 'back' || a === 'lats' || a === 'traps')
    case 'shoulders':
      return areas.some(a => a === 'shoulders' || a === 'delts' || a === 'deltoids')
    case 'core':
      return ex.exercise_type === 'core' || hasArea(CORE_AREAS)
    case 'cardio':
      return ex.exercise_type === 'cardio' || areas.includes('cardio')
    case 'push':
      return areas.some(a => PUSH_AREAS.includes(a))
    case 'pull':
      return areas.some(a => PULL_AREAS.includes(a))
  }
}

type Region = 'lower' | 'upper' | 'core' | 'full' | 'other'

function regionOf(ex: ExerciseLibraryItem): Region {
  const areas = areasOf(ex)
  if (ex.exercise_type === 'lower_body' || areas.some(a => LOWER_AREAS.has(a))) return 'lower'
  if (ex.exercise_type === 'core' || areas.some(a => CORE_AREAS.has(a))) return 'core'
  if (ex.exercise_type === 'upper_body' || areas.some(a => UPPER_AREAS.has(a))) return 'upper'
  if (ex.exercise_type === 'full_body') return 'full'
  return 'other'
}

const FULL_BODY_REGION_ORDER: Region[] = ['lower', 'upper', 'core', 'full', 'other']

function focusAreaOrder(focus: BuildFocusId): string[] {
  if (focus === 'full_body') return AREA_ORDER
  if (focus === 'upper_body') return AREA_ORDER.filter(a => UPPER_AREAS.has(a))
  if (focus === 'lower_body') return AREA_ORDER.filter(a => LOWER_AREAS.has(a))
  if (focus === 'core') return ['core', 'abs', 'obliques', 'lower back']
  if (focus === 'biceps') return ['biceps', 'arms']
  if (focus === 'triceps') return ['triceps', 'arms']
  if (focus === 'chest') return ['chest', 'pecs']
  if (focus === 'back') return ['back', 'lats', 'traps']
  if (focus === 'shoulders') return ['shoulders', 'delts', 'deltoids']
  if (focus === 'push') return PUSH_AREAS
  if (focus === 'pull') return PULL_AREAS
  return []
}

function isSpecificMuscleFocus(focus: BuildFocusId): boolean {
  return focus === 'biceps' || focus === 'triceps' || focus === 'chest' ||
    focus === 'back' || focus === 'shoulders' || focus === 'core' ||
    focus === 'push' || focus === 'pull'
}

/** True when the exercise's primary target is the chosen muscle group. */
function isPrimaryMatch(ex: ExerciseLibraryItem, focus: BuildFocusId): boolean {
  const targetAreas = focusAreaOrder(focus)
  const primary = primaryAreaOf(ex)
  if (primary && targetAreas.includes(primary)) return true
  if (focus === 'core' && ex.exercise_type === 'core') return true
  return false
}

// ─── Shuffle and fresh-first ──────────────────────────────────────────────────

/** Exercises done within this many days go behind ones that are fresh. */
export const RECENT_EXERCISE_DAYS = 7

/** Small seeded PRNG (mulberry32): the same seed always gives the same picks. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A fresh seed for a new build or a Shuffle press. Call from event handlers, not render. */
export function newBuildSeed(): number {
  return Math.floor(Math.random() * 4294967296)
}

/** Fisher-Yates shuffle driven by `random`; returns a new array. */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** "2026-12-20" or a timestamp → the local calendar date. */
function toLocalDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localISO(new Date(value))
}

/**
 * Exercises last done within `days` days up to `today` (inclusive), with that
 * date. Feed the result to `recentlyDone` so fresh exercises are picked first.
 */
export function recentExercises(
  lastPerformed: ReadonlyMap<number, string>,
  today: string,
  days = RECENT_EXERCISE_DAYS,
): Map<number, string> {
  const from = addDays(today, -days)
  const recent = new Map<number, string>()
  for (const [id, value] of lastPerformed) {
    const date = toLocalDate(value)
    if (date > from && date <= today) recent.set(id, date)
  }
  return recent
}

/** Whole days between a date and today, for "done 3d ago" labels. */
export function daysAgo(date: string, today: string): number {
  const [y1, m1, d1] = date.split('-').map(Number)
  const [y2, m2, d2] = today.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

export interface BuildWorkoutOptions {
  /** Exercise ids already on the target day — never selected again. */
  existingIds?: Iterable<number>
  /** How many exercises to pick (defaults to the focus's ideal size). */
  limit?: number
  /** Usage counts for week building; least-used exercises are preferred. */
  usage?: ReadonlyMap<number, number>
  /**
   * Shuffle seed. Without it the picks are stable (library order); with it, ties
   * and the order muscle groups are interleaved in are shuffled, so each seed
   * gives a different but repeatable day.
   */
  seed?: number
  /**
   * Exercise id → date last done, for exercises done recently. They are picked
   * only after every fresh match, oldest first. Muscle-group fit still wins: a
   * recent exercise that targets the chosen muscle beats a fresh secondary match.
   */
  recentlyDone?: ReadonlyMap<number, string>
}

/**
 * Picks exercises from the library matching a focus, returning at most `limit`
 * items. Results are deterministic and interleaved across primary muscle areas
 * (or lower/upper/core for full body) so a generated day is balanced instead of
 * taking every exercise from one group.
 */
export function buildWorkout(
  exercises: ExerciseLibraryItem[],
  focus: BuildFocusId,
  options: BuildWorkoutOptions = {},
): ExerciseLibraryItem[] {
  const focusDef = BUILD_FOCUSES.find(f => f.id === focus)
  const limit = Math.max(1, options.limit ?? focusDef?.limit ?? 4)
  const existing = new Set(options.existingIds ?? [])
  const usage = options.usage
  const recent = options.recentlyDone
  const random = options.seed === undefined ? null : seededRandom(options.seed)
  const areaOrder = focusAreaOrder(focus)
  const areaRank = new Map(areaOrder.map((a, i) => [a, i]))

  const candidates = exercises.filter(ex => !existing.has(ex.id) && matchesFocus(ex, focus))
  if (candidates.length === 0) return []

  // With a seed, a random rank replaces library order as the tie-breaker.
  const shuffleRank = new Map<number, number>()
  if (random) shuffled(candidates, random).forEach((ex, i) => shuffleRank.set(ex.id, i))

  const sorted = [...candidates].sort((a, b) => {
    const usedA = usage?.get(a.id) ?? 0
    const usedB = usage?.get(b.id) ?? 0
    if (usedA !== usedB) return usedA - usedB
    const areaA = primaryAreaOf(a)
    const areaB = primaryAreaOf(b)
    const rankA = areaRank.get(areaA) ?? areaOrder.length + (AREA_RANK.get(areaA) ?? AREA_ORDER.length)
    const rankB = areaRank.get(areaB) ?? areaOrder.length + (AREA_RANK.get(areaB) ?? AREA_ORDER.length)
    if (rankA !== rankB) return rankA - rankB
    if (random) return (shuffleRank.get(a.id) ?? 0) - (shuffleRank.get(b.id) ?? 0)
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    const byName = a.name.localeCompare(b.name)
    if (byName !== 0) return byName
    return a.id - b.id
  })

  const selectDiverse = (list: ExerciseLibraryItem[], max: number): ExerciseLibraryItem[] => {
    if (max <= 0 || list.length === 0) return []

    let groups: ExerciseLibraryItem[][]
    if (focus === 'full_body') {
      const byRegion = new Map<Region, ExerciseLibraryItem[]>()
      for (const ex of list) {
        const region = regionOf(ex)
        const bucket = byRegion.get(region)
        if (bucket) bucket.push(ex)
        else byRegion.set(region, [ex])
      }
      groups = FULL_BODY_REGION_ORDER
        .map(region => byRegion.get(region))
        .filter((group): group is ExerciseLibraryItem[] => !!group && group.length > 0)
      // Shuffle which region leads; every region still gets one pick per round.
      if (random) groups = shuffled(groups, random)
    } else {
      const byArea = new Map<string, ExerciseLibraryItem[]>()
      for (const ex of list) {
        const key = primaryAreaOf(ex) || 'untagged'
        const bucket = byArea.get(key)
        if (bucket) bucket.push(ex)
        else byArea.set(key, [ex])
      }
      groups = [...byArea.entries()]
        .sort(([a], [b]) => {
          if (a === 'untagged') return 1
          if (b === 'untagged') return -1
          const ra = areaRank.get(a) ?? areaOrder.length + (AREA_RANK.get(a) ?? AREA_ORDER.length)
          const rb = areaRank.get(b) ?? areaOrder.length + (AREA_RANK.get(b) ?? AREA_ORDER.length)
          return ra - rb || a.localeCompare(b)
        })
        .map(([, group]) => group)
      if (random) {
        // Shuffle the interleave order of muscle groups; untagged stays last.
        const last = groups.length > 0 && primaryAreaOf(groups[groups.length - 1][0]) === '' ? groups.pop() : undefined
        groups = shuffled(groups, random)
        if (last) groups.push(last)
      }
    }

    const picked: ExerciseLibraryItem[] = []
    let round = 0
    while (picked.length < max) {
      let progressed = false
      for (const group of groups) {
        const candidate = group[round]
        if (!candidate) continue
        picked.push(candidate)
        progressed = true
        if (picked.length === max) break
      }
      if (!progressed) break
      round += 1
    }
    return picked
  }

  // Least-used first by default; used items are only considered after every
  // unused match has been exhausted. Specific muscle focuses prefer exercises
  // whose primary impact area matches before secondary/compound matches.
  const used = (ex: ExerciseLibraryItem) => (usage?.get(ex.id) ?? 0) > 0
  const unusedCandidates = sorted.filter(ex => !used(ex))
  const usedCandidates = sorted.filter(used)
  const specific = isSpecificMuscleFocus(focus)
  const tiers: ExerciseLibraryItem[][] = specific
    ? [
        unusedCandidates.filter(ex => isPrimaryMatch(ex, focus)),
        unusedCandidates.filter(ex => !isPrimaryMatch(ex, focus)),
        usedCandidates.filter(ex => isPrimaryMatch(ex, focus)),
        usedCandidates.filter(ex => !isPrimaryMatch(ex, focus)),
      ]
    : [unusedCandidates, usedCandidates]

  // Within each tier, fresh exercises come first; recently done ones follow,
  // the longest-ago first.
  const lastDone = (ex: ExerciseLibraryItem) => recent?.get(ex.id) ?? null
  const freshFirst = (tier: ExerciseLibraryItem[]): ExerciseLibraryItem[][] => {
    if (!recent || recent.size === 0) return [tier]
    const fresh = tier.filter(ex => lastDone(ex) === null)
    const stale = tier
      .filter(ex => lastDone(ex) !== null)
      .map((ex, i) => ({ ex, i }))
      .sort((a, b) => (lastDone(a.ex) ?? '').localeCompare(lastDone(b.ex) ?? '') || a.i - b.i)
      .map(({ ex }) => ex)
    return [fresh, stale]
  }

  const result: ExerciseLibraryItem[] = []
  for (const tier of tiers.flatMap(freshFirst)) {
    if (result.length >= limit) break
    result.push(...selectDiverse(tier, limit - result.length))
  }
  return result
}

export function buildFocusLabel(focus: BuildFocusId): string {
  return BUILD_FOCUSES.find(f => f.id === focus)?.label ?? focus
}
