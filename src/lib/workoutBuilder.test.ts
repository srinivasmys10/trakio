import { describe, expect, it } from 'vitest'
import { BUILD_FOCUSES, buildWorkout } from './workoutBuilder'
import type { ExerciseLibraryItem, ExerciseType } from '../types'

let nextId = 1
function ex(
  name: string,
  exercise_type: ExerciseType,
  impact_areas: string[],
  sort_order = nextId,
): ExerciseLibraryItem {
  return {
    id: nextId++, name, description: '', exercise_type, impact_areas,
    default_sets: 3, default_reps: '10', audio_url: null,
    sort_order, created_by: null, created_at: '2026-01-01T00:00:00Z',
  }
}

const library: ExerciseLibraryItem[] = [
  ex('Bench Press', 'upper_body', ['chest', 'triceps']),
  ex('Incline Dumbbell Press', 'upper_body', ['chest', 'shoulders']),
  ex('Pull-up', 'upper_body', ['lats', 'biceps']),
  ex('Barbell Row', 'upper_body', ['back', 'biceps']),
  ex('Overhead Press', 'upper_body', ['shoulders', 'triceps']),
  ex('Bicep Curl', 'upper_body', ['biceps']),
  ex('Hammer Curl', 'upper_body', ['biceps', 'forearms']),
  ex('Tricep Pushdown', 'upper_body', ['triceps']),
  ex('Skull Crusher', 'upper_body', ['triceps']),
  ex('Squat', 'lower_body', ['quads', 'glutes']),
  ex('Deadlift', 'lower_body', ['hamstrings', 'back']),
  ex('Lunge', 'lower_body', ['quads', 'glutes']),
  ex('Calf Raise', 'lower_body', ['calves']),
  ex('Plank', 'core', ['core', 'abs']),
  ex('Russian Twist', 'core', ['obliques']),
  ex('Burpees', 'full_body', ['full body']),
  ex('Running', 'cardio', ['cardio']),
  ex('Stretch', 'flexibility', ['hamstrings']),
]

describe('buildWorkout', () => {
  it('exposes full body, upper/lower body and muscle-group focuses', () => {
    const ids = BUILD_FOCUSES.map(f => f.id)
    expect(ids).toEqual(expect.arrayContaining([
      'full_body', 'upper_body', 'lower_body', 'biceps', 'triceps', 'chest', 'back', 'shoulders', 'core', 'cardio',
    ]))
  })

  it('builds a balanced full-body day across lower, upper and core', () => {
    const picked = buildWorkout(library, 'full_body')
    expect(picked).toHaveLength(5)
    const regions = picked.map(p => {
      if (p.exercise_type === 'lower_body' || p.impact_areas.some(a => ['quads', 'hamstrings', 'glutes', 'calves'].includes(a))) return 'lower'
      if (p.exercise_type === 'core' || p.impact_areas.some(a => ['core', 'abs', 'obliques'].includes(a))) return 'core'
      return 'upper'
    })
    expect(regions).toEqual(expect.arrayContaining(['lower', 'upper', 'core']))
    expect(new Set(picked.map(p => p.id)).size).toBe(picked.length)
    // Flexibility work is not pulled into a full-body strength day.
    expect(picked.map(p => p.name)).not.toContain('Stretch')
  })

  it('matches upper body by both type and impact area', () => {
    const picked = buildWorkout(library, 'upper_body', { limit: 4 })
    expect(picked).toHaveLength(4)
    const names = picked.map(p => p.name)
    expect(names.some(n => ['Bench Press', 'Incline Dumbbell Press', 'Pull-up', 'Barbell Row', 'Overhead Press', 'Bicep Curl', 'Hammer Curl', 'Tricep Pushdown', 'Skull Crusher'].includes(n))).toBe(true)
    expect(names).not.toContain('Squat')
    // Balanced: does not take two exercises with the same primary area before
    // sampling another group.
    const primary = picked.map(p => p.impact_areas[0])
    expect(new Set(primary).size).toBeGreaterThan(1)
  })

  it('matches lower body and isolation focuses like biceps and triceps', () => {
    const lower = buildWorkout(library, 'lower_body', { limit: 4 })
    expect(lower.every(p => p.exercise_type === 'lower_body')).toBe(true)
    expect(lower.map(p => p.name)).toEqual(expect.arrayContaining(['Squat', 'Lunge']))

    const biceps = buildWorkout(library, 'biceps')
    expect(biceps.length).toBe(3)
    expect(biceps.every(p => p.impact_areas.includes('biceps'))).toBe(true)

    const triceps = buildWorkout(library, 'triceps')
    expect(triceps.length).toBeGreaterThanOrEqual(2)
    expect(triceps.every(p => p.impact_areas.includes('triceps'))).toBe(true)
  })

  it('never adds exercises already on the day', () => {
    const existing = library.filter(p => p.impact_areas.includes('biceps')).slice(0, 1).map(p => p.id)
    const picked = buildWorkout(library, 'biceps', { existingIds: existing })
    expect(picked.length).toBe(3)
    expect(picked.some(p => existing.includes(p.id))).toBe(false)
  })

  it('returns an empty list when every match already exists', () => {
    const allBiceps = library.filter(p => p.impact_areas.includes('biceps')).map(p => p.id)
    expect(buildWorkout(library, 'biceps', { existingIds: allBiceps })).toEqual([])
  })

  it('prefers least-used exercises when building a week so days differ', () => {
    const dayOne = buildWorkout(library, 'upper_body', { limit: 3 })
    const usage = new Map<number, number>()
    for (const p of dayOne) usage.set(p.id, 1)

    const dayTwo = buildWorkout(library, 'upper_body', { limit: 3, usage })
    expect(dayTwo).toHaveLength(3)
    expect(dayTwo.some(p => dayOne.some(d => d.id === p.id))).toBe(false)
  })

  it('respects the requested exercise count', () => {
    expect(buildWorkout(library, 'full_body', { limit: 2 })).toHaveLength(2)
    expect(buildWorkout(library, 'full_body', { limit: 8 })).toHaveLength(8)
    expect(buildWorkout(library, 'upper_body', { limit: 1 })).toHaveLength(1)
  })

  it('returns an empty list when the library has no matching exercises', () => {
    const onlyCardio = [ex('Running', 'cardio', ['cardio'])]
    expect(buildWorkout(onlyCardio, 'biceps')).toEqual([])
  })
})
