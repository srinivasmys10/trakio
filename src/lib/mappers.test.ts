import { describe, expect, it } from 'vitest'
import {
  deriveDayCompletion, isBucketAudioUrl, rowToDayCompletion, rowToExercise,
  rowToSlot, safeAvatarUrl,
} from './mappers'
import type { ExerciseLibraryRow, WorkoutPlanRowWithExercise } from '../types/rows'

const exRow: ExerciseLibraryRow = {
  id: 7, name: 'Squat', description: 'Bend', exercise_type: 'lower_body',
  impact_areas: ['quads'], default_sets: 3, default_reps: '10', audio_url: null,
  sort_order: 1, created_by: 'user-1', archived_at: null, created_at: '2026-01-01T00:00:00Z',
}

describe('mappers', () => {
  it('maps valid exercise rows', () => {
    expect(rowToExercise(exRow)).toMatchObject({
      id: 7, name: 'Squat', exercise_type: 'lower_body',
      impact_areas: ['quads'], created_by: 'user-1',
    })
  })

  it('falls back safely for unknown enum values and missing fields', () => {
    const bad = { ...exRow, exercise_type: 'made_up', impact_areas: null, description: null } as unknown as ExerciseLibraryRow
    const mapped = rowToExercise(bad)
    expect(mapped.exercise_type).toBe('other')
    expect(mapped.impact_areas).toEqual([])
    expect(mapped.description).toBe('')
  })

  it('maps joined slots and tolerates a missing relation', () => {
    const row: WorkoutPlanRowWithExercise = {
      id: 1, user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
      exercise_id: 7, custom_sets: null, custom_reps: null, notes: '',
      sort_order: 1, completed_at: null, created_at: '2026-01-01T00:00:00Z',
      exercise_library: exRow,
    }
    expect(rowToSlot(row)).toMatchObject({ completed: false })
    expect(rowToSlot(row).exercise.name).toBe('Squat')
    const missing = rowToSlot({ ...row, exercise_library: null })
    expect(missing.exercise.name).toBe('Unknown exercise')
    expect(missing.exercise.id).toBe(7)
  })

  it('derives slot completion from completed_at', () => {
    const row: WorkoutPlanRowWithExercise = {
      id: 1, user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
      exercise_id: 7, custom_sets: null, custom_reps: null, notes: '',
      sort_order: 1, completed_at: '2026-10-05T10:00:00Z', created_at: '2026-01-01T00:00:00Z',
      exercise_library: exRow,
    }
    expect(rowToSlot(row).completed).toBe(true)
  })

  it('derives day completion', () => {
    expect(deriveDayCompletion([])).toBe(false)
    expect(deriveDayCompletion([{ completed: true }])).toBe(true)
    expect(deriveDayCompletion([{ completed: true }, { completed: false }])).toBe(false)
  })

  it('maps day completion rows from completed_at', () => {
    expect(rowToDayCompletion({
      id: 3, user_id: 'u', week_start: '2026-10-05', weekday: 'Friday',
      completed_at: '2026-10-09T10:00:00Z',
    })).toMatchObject({ id: 3, weekday: 'Friday', completed: true })
    expect(rowToDayCompletion({
      id: 4, user_id: 'u', week_start: '2026-10-05', weekday: 'Saturday',
      completed_at: null,
    })).toMatchObject({ completed: false })
  })

  it('only accepts audio URLs from our storage bucket', () => {
    const base = 'https://abc.supabase.co'
    expect(isBucketAudioUrl(
      'https://abc.supabase.co/storage/v1/object/public/exercise-audio/u1/a.webm', base,
    )).toBe(true)
    expect(isBucketAudioUrl('https://evil.example/storage/v1/object/public/exercise-audio/u1/a.webm', base)).toBe(false)
    expect(isBucketAudioUrl('https://abc.supabase.co/storage/v1/object/public/other/u1/a.webm', base)).toBe(false)
    expect(isBucketAudioUrl('javascript:alert(1)', base)).toBe(false)
    expect(isBucketAudioUrl(null, base)).toBe(false)
    expect(isBucketAudioUrl('https://abc.supabase.co/x', '')).toBe(false)
  })

  it('only accepts https avatar URLs from known providers', () => {
    expect(safeAvatarUrl('https://lh3.googleusercontent.com/a/abc')).toBe('https://lh3.googleusercontent.com/a/abc')
    expect(safeAvatarUrl('http://lh3.googleusercontent.com/a/abc')).toBeNull()
    expect(safeAvatarUrl('https://evil.example/avatar.png')).toBeNull()
    expect(safeAvatarUrl('data:image/svg+xml,<svg/>')).toBeNull()
    expect(safeAvatarUrl(undefined)).toBeNull()
  })
})
