import { canonicalMuscle, muscleName } from './muscles'
import {
  isExerciseDifficulty,
  type ExerciseDifficulty, type ExerciseLibraryItem, type ExerciseMetadataInput,
} from '../types'

// ─── Exercise metadata (Phase 1C-i) ───────────────────────────────────────────
// Typed constants, sanitizers and fallback helpers. Existing exercises created
// before the metadata schema only have free-text `impact_areas`; every helper
// accepts optional fields so those rows keep working everywhere.

export const EQUIPMENT_OPTIONS = [
  'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'bodyweight', 'bands', 'cardio', 'other',
] as const
export type Equipment = typeof EQUIPMENT_OPTIONS[number]

export const DIFFICULTY_OPTIONS: readonly ExerciseDifficulty[] = ['beginner', 'intermediate', 'advanced']

export const DIFFICULTY_LABELS: Record<ExerciseDifficulty, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}

export const EXERCISE_METADATA_LIMITS = {
  slugMax: 80,
  primaryMusclesMax: 8,
  secondaryMusclesMax: 10,
  equipmentMax: 10,
  instructionsMax: 30,
  aliasesMax: 20,
  muscleListChars: 400,
  secondaryMuscleListChars: 500,
  equipmentListChars: 400,
  instructionsChars: 6000,
  aliasesChars: 1000,
  itemMax: 120,
} as const

export function normalizeSlug(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const slug = value.trim().toLowerCase()
  if (!slug) return null
  return slug.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, EXERCISE_METADATA_LIMITS.slugMax) || null
}

/** Validates a slug already expected to be normalized lowercase-kebab. */
export function isValidSlug(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= EXERCISE_METADATA_LIMITS.slugMax
}

function sanitizeList(
  values: unknown,
  maxItems: number,
  maxChars: number,
  maxItemLength: number = EXERCISE_METADATA_LIMITS.itemMax,
): string[] {
  if (!Array.isArray(values)) return []
  const out: string[] = []
  const seen = new Set<string>()
  let total = 0
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const item = raw.trim().replace(/\s+/g, ' ').slice(0, maxItemLength)
    if (!item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    if (out.length >= maxItems || total + item.length > maxChars) break
    seen.add(key)
    out.push(item)
    total += item.length
  }
  return out
}

export function sanitizeMuscleList(values: unknown, secondary = false): string[] {
  const canonical = Array.isArray(values)
    ? values
        .map(value => (typeof value === 'string' ? canonicalMuscle(value) : null))
        .filter((value): value is NonNullable<typeof value> => value !== null)
    : []
  return sanitizeList(
    canonical,
    secondary ? EXERCISE_METADATA_LIMITS.secondaryMusclesMax : EXERCISE_METADATA_LIMITS.primaryMusclesMax,
    secondary ? EXERCISE_METADATA_LIMITS.secondaryMuscleListChars : EXERCISE_METADATA_LIMITS.muscleListChars,
    80,
  )
}

export function sanitizeEquipmentList(values: unknown): string[] {
  return sanitizeList(
    Array.isArray(values) ? values.map(v => (typeof v === 'string' ? v.toLowerCase().replace(/\s+/g, '-') : v)) : values,
    EXERCISE_METADATA_LIMITS.equipmentMax,
    EXERCISE_METADATA_LIMITS.equipmentListChars,
    40,
  )
}

export function sanitizeInstructionList(values: unknown): string[] {
  return sanitizeList(
    values,
    EXERCISE_METADATA_LIMITS.instructionsMax,
    EXERCISE_METADATA_LIMITS.instructionsChars,
    1000,
  )
}

export function sanitizeAliasList(values: unknown): string[] {
  return sanitizeList(
    values,
    EXERCISE_METADATA_LIMITS.aliasesMax,
    EXERCISE_METADATA_LIMITS.aliasesChars,
    120,
  )
}

/** Converts a comma-separated form value into trimmed unique entries. */
export function parseMetadataList(value: string, maxItems: number): string[] {
  return sanitizeList(value.split(','), maxItems, maxItems * 120)
}

/** Converts newline/semicolon-separated instructions into a clean list. */
export function parseInstructionText(value: string): string[] {
  return sanitizeInstructionList(value.split(/\r?\n/))
}

/**
 * Returns only the metadata columns present on the input, normalized to the DB
 * constraints. Shared by online writes and local library drafts.
 */
export function sanitizeExerciseMetadata(input: ExerciseMetadataInput): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (input.slug !== undefined) out.slug = normalizeSlug(input.slug)
  if (input.primary_muscles !== undefined) out.primary_muscles = sanitizeMuscleList(input.primary_muscles)
  if (input.secondary_muscles !== undefined) out.secondary_muscles = sanitizeMuscleList(input.secondary_muscles, true)
  if (input.equipment !== undefined) out.equipment = sanitizeEquipmentList(input.equipment)
  if (input.difficulty !== undefined) {
    out.difficulty = typeof input.difficulty === 'string' && isExerciseDifficulty(input.difficulty)
      ? input.difficulty
      : null
  }
  if (input.instructions !== undefined) out.instructions = sanitizeInstructionList(input.instructions)
  if (input.aliases !== undefined) out.aliases = sanitizeAliasList(input.aliases)
  return out
}

/** User-facing validation for the metadata portion of the exercise form. */
export function validateExerciseMetadata(input: ExerciseMetadataInput): string | null {
  if (input.slug !== undefined && input.slug !== null) {
    const raw = String(input.slug).trim()
    if (raw && !isValidSlug(raw.toLowerCase())) {
      return 'Slug must use lowercase letters, numbers and single hyphens.'
    }
  }
  if (input.difficulty !== undefined && input.difficulty !== null && !isExerciseDifficulty(input.difficulty)) {
    return 'Choose a valid difficulty.'
  }
  if (input.primary_muscles) {
    if (input.primary_muscles.length > EXERCISE_METADATA_LIMITS.primaryMusclesMax) {
      return `Use at most ${EXERCISE_METADATA_LIMITS.primaryMusclesMax} primary muscles.`
    }
    if (input.primary_muscles.some(value => !canonicalMuscle(value))) {
      return 'Use valid muscle groups in primary muscles.'
    }
  }
  if (input.secondary_muscles) {
    if (input.secondary_muscles.length > EXERCISE_METADATA_LIMITS.secondaryMusclesMax) {
      return `Use at most ${EXERCISE_METADATA_LIMITS.secondaryMusclesMax} secondary muscles.`
    }
    if (input.secondary_muscles.some(value => !canonicalMuscle(value))) {
      return 'Use valid muscle groups in secondary muscles.'
    }
  }
  if (input.equipment && input.equipment.length > EXERCISE_METADATA_LIMITS.equipmentMax) {
    return `Use at most ${EXERCISE_METADATA_LIMITS.equipmentMax} equipment types.`
  }
  if (input.instructions && input.instructions.length > EXERCISE_METADATA_LIMITS.instructionsMax) {
    return `Use at most ${EXERCISE_METADATA_LIMITS.instructionsMax} instruction steps.`
  }
  if (input.aliases && input.aliases.length > EXERCISE_METADATA_LIMITS.aliasesMax) {
    return `Use at most ${EXERCISE_METADATA_LIMITS.aliasesMax} aliases.`
  }
  return null
}

// ─── Read helpers with legacy fallbacks ───────────────────────────────────────

export function exercisePrimaryMuscles(ex: Partial<ExerciseLibraryItem>): string[] {
  const structured = ex.primary_muscles ?? []
  if (structured.length > 0) return structured
  return ex.impact_areas ?? []
}

export function exerciseSecondaryMuscles(ex: Partial<ExerciseLibraryItem>): string[] {
  return ex.secondary_muscles ?? []
}

/** All structured muscles, or legacy impact areas when no structured data exists. */
export function exerciseMuscles(ex: Partial<ExerciseLibraryItem>): string[] {
  const structured = [...(ex.primary_muscles ?? []), ...(ex.secondary_muscles ?? [])]
  if (structured.length > 0) return [...new Set(structured)]
  return ex.impact_areas ?? []
}

export function exerciseEquipment(ex: Partial<ExerciseLibraryItem>): string[] {
  return ex.equipment ?? []
}

export function exerciseAliases(ex: Partial<ExerciseLibraryItem>): string[] {
  return ex.aliases ?? []
}

/** Names an exercise may be matched by (its own name first, then aliases). */
export function exerciseMatchNames(ex: Partial<ExerciseLibraryItem>): string[] {
  const names = [ex.name ?? '', ...exerciseAliases(ex)]
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export function exerciseMetadataLabel(difficulty: string | null | undefined): string | null {
  return isExerciseDifficulty(difficulty) ? DIFFICULTY_LABELS[difficulty] : null
}

export function formatMuscleLabel(raw: string): string {
  return muscleName(raw)
}

export interface ExerciseMetadataFilter {
  muscle?: string | null
  secondary?: boolean
  equipment?: string | null
  difficulty?: ExerciseDifficulty | null
}

/** Matches metadata filters; an empty/null filter always matches. */
export function matchesExerciseMetadataFilter(
  ex: Partial<ExerciseLibraryItem>,
  filter: ExerciseMetadataFilter,
): boolean {
  if (filter.muscle) {
    const pool = filter.secondary ? exerciseMuscles(ex) : exercisePrimaryMuscles(ex)
    if (!pool.some(m => m === filter.muscle || canonicalMuscle(m) === filter.muscle)) return false
  }
  if (filter.equipment) {
    if (!exerciseEquipment(ex).some(e => e.toLowerCase() === filter.equipment!.toLowerCase())) return false
  }
  if (filter.difficulty) {
    if (ex.difficulty !== filter.difficulty) return false
  }
  return true
}
