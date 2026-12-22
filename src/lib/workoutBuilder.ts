import type { ExerciseLibraryItem } from '../types'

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

export interface BuildFocus {
  id: BuildFocusId
  label: string
  icon: string
  limit: number
}

export const BUILD_FOCUSES: readonly BuildFocus[] = [
  { id: 'full_body',  label: 'Full Body',  icon: '⚡', limit: 5 },
  { id: 'upper_body', label: 'Upper Body', icon: '💪', limit: 4 },
  { id: 'lower_body', label: 'Lower Body', icon: '🦵', limit: 4 },
  { id: 'biceps',     label: 'Biceps',     icon: '💪', limit: 3 },
  { id: 'triceps',    label: 'Triceps',    icon: '💪', limit: 3 },
  { id: 'chest',      label: 'Chest',      icon: '🫀', limit: 3 },
  { id: 'back',       label: 'Back',       icon: '🔙', limit: 3 },
  { id: 'shoulders',  label: 'Shoulders',  icon: '🏋', limit: 3 },
  { id: 'core',       label: 'Core',       icon: '🎯', limit: 3 },
  { id: 'cardio',     label: 'Cardio',     icon: '🏃', limit: 3 },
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

const AREA_ORDER = [
  'chest', 'shoulders', 'delts', 'back', 'lats', 'traps', 'biceps', 'triceps', 'forearms',
  'core', 'abs', 'obliques', 'lower back', 'glutes', 'quads', 'hamstrings', 'calves', 'hip flexors',
]
const AREA_RANK = new Map(AREA_ORDER.map((area, i) => [area, i]))

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/[_-]+/g, ' ')

const areasOf = (ex: ExerciseLibraryItem): string[] =>
  ex.impact_areas.map(normalize).filter(Boolean)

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
  return []
}

function isSpecificMuscleFocus(focus: BuildFocusId): boolean {
  return focus === 'biceps' || focus === 'triceps' || focus === 'chest' ||
    focus === 'back' || focus === 'shoulders' || focus === 'core'
}

/** True when the exercise's primary target is the chosen muscle group. */
function isPrimaryMatch(ex: ExerciseLibraryItem, focus: BuildFocusId): boolean {
  const targetAreas = focusAreaOrder(focus)
  const primary = normalize(ex.impact_areas[0] ?? '')
  if (primary && targetAreas.includes(primary)) return true
  if (focus === 'core' && ex.exercise_type === 'core') return true
  return false
}

export interface BuildWorkoutOptions {
  /** Exercise ids already on the target day — never selected again. */
  existingIds?: Iterable<number>
  /** How many exercises to pick (defaults to the focus's ideal size). */
  limit?: number
  /** Usage counts for week building; least-used exercises are preferred. */
  usage?: ReadonlyMap<number, number>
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
  const areaOrder = focusAreaOrder(focus)
  const areaRank = new Map(areaOrder.map((a, i) => [a, i]))

  const candidates = exercises.filter(ex => !existing.has(ex.id) && matchesFocus(ex, focus))
  if (candidates.length === 0) return []

  const sorted = [...candidates].sort((a, b) => {
    const usedA = usage?.get(a.id) ?? 0
    const usedB = usage?.get(b.id) ?? 0
    if (usedA !== usedB) return usedA - usedB
    const areaA = normalize(a.impact_areas[0] ?? '')
    const areaB = normalize(b.impact_areas[0] ?? '')
    const rankA = areaRank.get(areaA) ?? areaOrder.length + (AREA_RANK.get(areaA) ?? AREA_ORDER.length)
    const rankB = areaRank.get(areaB) ?? areaOrder.length + (AREA_RANK.get(areaB) ?? AREA_ORDER.length)
    if (rankA !== rankB) return rankA - rankB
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
    } else {
      const byArea = new Map<string, ExerciseLibraryItem[]>()
      for (const ex of list) {
        const key = normalize(ex.impact_areas[0] ?? '') || 'untagged'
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

  const result: ExerciseLibraryItem[] = []
  for (const tier of tiers) {
    if (result.length >= limit) break
    result.push(...selectDiverse(tier, limit - result.length))
  }
  return result
}

export function buildFocusLabel(focus: BuildFocusId): string {
  return BUILD_FOCUSES.find(f => f.id === focus)?.label ?? focus
}
