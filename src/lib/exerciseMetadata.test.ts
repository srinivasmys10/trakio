import { describe, expect, it } from 'vitest'
import {
  EXERCISE_METADATA_LIMITS, exerciseAliases, exerciseEquipment, exerciseMatchNames,
  exerciseMetadataLabel, exerciseMuscles, exercisePrimaryMuscles, exerciseSecondaryMuscles,
  isValidSlug, matchesExerciseMetadataFilter, normalizeSlug, parseInstructionText,
  parseMetadataList, sanitizeAliasList, sanitizeEquipmentList, sanitizeExerciseMetadata,
  sanitizeInstructionList, sanitizeMuscleList, validateExerciseMetadata,
} from './exerciseMetadata'
import type { ExerciseLibraryItem } from '../types'

function legacyExercise(overrides: Partial<ExerciseLibraryItem> = {}): ExerciseLibraryItem {
  return {
    id: 1,
    name: 'Legacy Squat',
    description: '',
    exercise_type: 'lower_body',
    impact_areas: ['quads', 'glutes'],
    default_sets: 3,
    default_reps: '10',
    sort_order: 1,
    created_by: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('exercise metadata sanitizers', () => {
  it('normalizes slugs and rejects invalid shapes', () => {
    expect(normalizeSlug('  Back Squat / Barbell  ')).toBe('back-squat-barbell')
    expect(normalizeSlug('---')).toBeNull()
    expect(normalizeSlug('')).toBeNull()
    expect(isValidSlug('back-squat')).toBe(true)
    expect(isValidSlug('back--squat')).toBe(false)
    expect(isValidSlug('Back-Squat')).toBe(false)
    expect(isValidSlug('a'.repeat(EXERCISE_METADATA_LIMITS.slugMax + 1))).toBe(false)
  })

  it('canonicalizes muscles and deduplicates lists', () => {
    expect(sanitizeMuscleList(['quads', 'Quads', 'glutes', 'not-a-muscle'])).toEqual(['quads', 'glutes'])
    expect(sanitizeMuscleList(['chest', 'triceps'], true)).toEqual(['chest', 'triceps'])
    expect(sanitizeMuscleList('not-an-array')).toEqual([])
    expect(parseMetadataList('chest, back, chest, ', 8)).toEqual(['chest', 'back'])
    expect(sanitizeEquipmentList(['Barbell', 'DUMBBELL', 'barbell'])).toEqual(['barbell', 'dumbbell'])
    expect(sanitizeAliasList([' back squat ', 'Back Squat', 'barbell squat'])).toEqual(['back squat', 'barbell squat'])
    expect(parseInstructionText('Set up\n\nBrace\r\nDrive up\n')).toEqual(['Set up', 'Brace', 'Drive up'])
    expect(sanitizeInstructionList(Array.from({ length: EXERCISE_METADATA_LIMITS.instructionsMax + 5 }, (_, i) => `step ${i}`)))
      .toHaveLength(EXERCISE_METADATA_LIMITS.instructionsMax)
  })

  it('sanitizes only present metadata fields', () => {
    expect(sanitizeExerciseMetadata({ slug: 'Back Squat' })).toEqual({ slug: 'back-squat' })
    expect(sanitizeExerciseMetadata({
      primary_muscles: ['Quads'],
      secondary_muscles: ['glutes'],
      equipment: ['Barbell'],
      difficulty: 'intermediate',
      instructions: ['Brace', 'Squat'],
      aliases: ['back squat'],
    })).toEqual({
      primary_muscles: ['quads'],
      secondary_muscles: ['glutes'],
      equipment: ['barbell'],
      difficulty: 'intermediate',
      instructions: ['Brace', 'Squat'],
      aliases: ['back squat'],
    })
    expect(sanitizeExerciseMetadata({ difficulty: 'expert' as never })).toEqual({ difficulty: null })
  })

  it('validates metadata input with user-facing messages', () => {
    expect(validateExerciseMetadata({})).toBeNull()
    expect(validateExerciseMetadata({ slug: 'back-squat', difficulty: 'beginner' })).toBeNull()
    expect(validateExerciseMetadata({ slug: 'Bad Slug' })).toMatch(/lowercase/)
    expect(validateExerciseMetadata({ difficulty: 'expert' as never })).toMatch(/difficulty/)
    expect(validateExerciseMetadata({
      primary_muscles: Array.from({ length: EXERCISE_METADATA_LIMITS.primaryMusclesMax + 1 }, () => 'chest'),
    })).toMatch(/primary muscles/)
    expect(validateExerciseMetadata({ primary_muscles: ['not-a-muscle'] })).toMatch(/valid muscle/)
    expect(validateExerciseMetadata({ secondary_muscles: ['not-a-muscle'] })).toMatch(/valid muscle/)
    expect(validateExerciseMetadata({ equipment: Array.from({ length: EXERCISE_METADATA_LIMITS.equipmentMax + 1 }, () => 'barbell') }))
      .toMatch(/equipment/)
    expect(validateExerciseMetadata({ instructions: Array.from({ length: EXERCISE_METADATA_LIMITS.instructionsMax + 1 }, () => 'step') }))
      .toMatch(/instruction/)
    expect(validateExerciseMetadata({ aliases: Array.from({ length: EXERCISE_METADATA_LIMITS.aliasesMax + 1 }, () => 'alias') }))
      .toMatch(/aliases/)
  })
})

describe('exercise metadata read helpers', () => {
  it('falls back to legacy impact areas when structured metadata is missing', () => {
    const legacy = legacyExercise()
    expect(exercisePrimaryMuscles(legacy)).toEqual(['quads', 'glutes'])
    expect(exerciseSecondaryMuscles(legacy)).toEqual([])
    expect(exerciseMuscles(legacy)).toEqual(['quads', 'glutes'])
    expect(exerciseEquipment(legacy)).toEqual([])
    expect(exerciseAliases(legacy)).toEqual([])
    expect(exerciseMatchNames(legacy)).toEqual(['Legacy Squat'])
    expect(exerciseMetadataLabel(legacy.difficulty)).toBeNull()
  })

  it('prefers structured metadata when present', () => {
    const structured = legacyExercise({
      name: 'Barbell Back Squat',
      primary_muscles: ['quads'],
      secondary_muscles: ['glutes', 'quads'],
      equipment: ['barbell'],
      difficulty: 'intermediate',
      aliases: ['back squat', 'Barbell Back Squat'],
    })
    expect(exercisePrimaryMuscles(structured)).toEqual(['quads'])
    expect(exerciseSecondaryMuscles(structured)).toEqual(['glutes', 'quads'])
    expect(exerciseMuscles(structured)).toEqual(['quads', 'glutes'])
    expect(exerciseEquipment(structured)).toEqual(['barbell'])
    expect(exerciseAliases(structured)).toEqual(['back squat', 'Barbell Back Squat'])
    expect(exerciseMatchNames(structured)).toEqual(['Barbell Back Squat', 'back squat'])
    expect(exerciseMetadataLabel(structured.difficulty)).toBe('Intermediate')
  })

  it('matches muscle, equipment and difficulty filters with legacy fallback', () => {
    const legacy = legacyExercise()
    const structured = legacyExercise({
      primary_muscles: ['quads'],
      secondary_muscles: ['glutes'],
      equipment: ['barbell'],
      difficulty: 'intermediate',
    })
    expect(matchesExerciseMetadataFilter(legacy, { muscle: 'quads' })).toBe(true)
    expect(matchesExerciseMetadataFilter(legacy, { muscle: 'quads', secondary: false })).toBe(true)
    // Legacy rows have no structured primary list, so impact_areas act as both.
    expect(matchesExerciseMetadataFilter(legacy, { muscle: 'glutes', secondary: false })).toBe(true)
    expect(matchesExerciseMetadataFilter(legacy, { muscle: 'glutes', secondary: true })).toBe(true)
    expect(matchesExerciseMetadataFilter(legacy, { muscle: 'chest', secondary: true })).toBe(false)
    expect(matchesExerciseMetadataFilter(structured, { muscle: 'glutes', secondary: true })).toBe(true)
    expect(matchesExerciseMetadataFilter(structured, { muscle: 'glutes', secondary: false })).toBe(false)
    expect(matchesExerciseMetadataFilter(structured, { equipment: 'barbell' })).toBe(true)
    expect(matchesExerciseMetadataFilter(structured, { equipment: 'BARBELL' })).toBe(true)
    expect(matchesExerciseMetadataFilter(structured, { equipment: 'dumbbell' })).toBe(false)
    expect(matchesExerciseMetadataFilter(structured, { difficulty: 'intermediate' })).toBe(true)
    expect(matchesExerciseMetadataFilter(structured, { difficulty: 'advanced' })).toBe(false)
    expect(matchesExerciseMetadataFilter(legacy, { difficulty: 'beginner' })).toBe(false)
    expect(matchesExerciseMetadataFilter(legacy, {})).toBe(true)
  })
})
