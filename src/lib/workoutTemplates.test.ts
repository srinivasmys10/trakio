import { describe, expect, it } from 'vitest'
import { STRENGTH_TEMPLATES, getStrengthTemplate } from '../data/strengthTemplates'
import {
  createSessionFromPlanSlots, createSessionFromTemplate, exerciseSearchNames, expandWorkoutTemplate,
  templateExerciseCount, templateToSessionInput, templateToWeekEntries,
} from './workoutTemplates'
import type { ExerciseLibraryItem, WorkoutSlot, WorkoutTemplate } from '../types'

function exercise(id: number, name: string, overrides: Partial<ExerciseLibraryItem> = {}): ExerciseLibraryItem {
  return {
    id,
    name,
    description: '',
    exercise_type: 'upper_body',
    impact_areas: [],
    default_sets: 3,
    default_reps: '8',
    sort_order: id,
    created_by: null,
    created_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

const template: WorkoutTemplate = {
  id: 'template-1',
  name: 'Test Day',
  description: 'A test template',
  focus: 'Test',
  exercises: [
    { name: 'Back Squat', aliases: ['Squat'], sets: 3, reps: 5, restSec: 150, notes: 'Brace' },
    { name: 'Bench Press', sets: 4, reps: 8 },
    { name: 'Missing Move', sets: 3, reps: 10 },
  ],
}

describe('template expansion', () => {
  it('matches normalized names and aliases exactly without creating exercises', () => {
    const library = [
      exercise(1, 'Back Squat'),
      exercise(2, 'Barbell Bench Press', { aliases: ['Bench Press'] }),
      exercise(-1, 'Bench Press'),
    ]
    expect(exerciseSearchNames(library[1])).toEqual(['barbell bench press', 'bench press'])
    const expansion = expandWorkoutTemplate(template, library)
    expect(expansion.matched.map(match => [match.templateExercise.name, match.exercise.id])).toEqual([
      ['Back Squat', 1],
      ['Bench Press', 2],
    ])
    expect(expansion.unmatched.map(item => item.name)).toEqual(['Missing Move'])
    expect(library).toHaveLength(3)
    expect(templateExerciseCount(template)).toBe(3)
  })

  it('prefers an exact name match over an alias match', () => {
    const library = [
      exercise(1, 'Barbell Bench Press', { aliases: ['Bench Press'] }),
      exercise(2, 'bench-press'),
    ]
    const expansion = expandWorkoutTemplate(template, library)
    const bench = expansion.matched.find(match => match.templateExercise.name === 'Bench Press')
    expect(bench?.exercise.id).toBe(2)
  })

  it('is case, punctuation and whitespace insensitive on names and aliases', () => {
    const library = [exercise(1, "Farmer's Walk", { aliases: ['Farmer Carry'] })]
    const local: WorkoutTemplate = {
      id: 't', name: 'T', description: '', focus: '',
      exercises: [{ name: 'farmer carry', sets: 2, reps: 1 }],
    }
    expect(expandWorkoutTemplate(local, library).matched[0].exercise.id).toBe(1)
    const apostrophe: WorkoutTemplate = {
      id: 't2', name: 'T2', description: '', focus: '',
      exercises: [{ name: 'Farmers Walk', sets: 2, reps: 1 }],
    }
    expect(expandWorkoutTemplate(apostrophe, library).matched[0].exercise.id).toBe(1)
  })

  it('creates draft sessions with fresh UUIDs, clamped values and template metadata', () => {
    const library = [exercise(1, 'Back Squat'), exercise(2, 'Bench Press', { aliases: ['Bench Press'] })]
    const expansion = expandWorkoutTemplate(template, library)
    const created = createSessionFromTemplate(template, expansion.matched, {
      now: new Date('2026-12-31T09:00:00.000Z'),
      timezone: 'UTC',
      localDate: '2026-12-31',
    })
    expect(created).toMatchObject({
      name: 'Test Day',
      source: 'template',
      sourceUid: null,
      timezone: 'UTC',
      localDate: '2026-12-31',
    })
    expect(created.exercises).toHaveLength(2)
    expect(created.exercises[0]).toMatchObject({
      exerciseId: 1,
      exerciseName: 'Back Squat',
      position: 0,
      restSec: 150,
      notes: 'Brace',
    })
    expect(created.exercises[0].sets).toHaveLength(3)
    expect(created.exercises[0].sets.every(set => set.reps === 5)).toBe(true)
    expect(created.exercises[1].sets).toHaveLength(4)
    expect(created.exercises[1].sets.every(set => set.reps === 8)).toBe(true)
    // Two expansions produce different ids for session, exercises and sets,
    // and no shared source_uid that would trip the unique index.
    const again = templateToSessionInput(template, library)
    expect(again.session.id).not.toBe(created.id)
    expect(again.session.exercises[0].id).not.toBe(created.exercises[0].id)
    expect(again.session.sourceUid).toBeNull()
    expect(created.sourceUid).toBeNull()
    expect(again.expansion.unmatched).toHaveLength(1)
  })

  it('builds planner slot entries for a weekday, preserving sets/reps/notes and order', () => {
    const library = [exercise(1, 'Back Squat'), exercise(2, 'Bench Press')]
    const expansion = expandWorkoutTemplate(template, library)
    const entries = templateToWeekEntries(expansion.matched, 'Wednesday', [
      { weekday: 'Wednesday', sort_order: 4 },
      { weekday: 'Monday', sort_order: 9 },
    ])
    expect(entries).toEqual([
      {
        weekday: 'Wednesday', exerciseId: 1, sortOrder: 5,
        customSets: 3, customReps: '5', notes: 'Brace',
      },
      {
        weekday: 'Wednesday', exerciseId: 2, sortOrder: 6,
        customSets: 4, customReps: '8', notes: '',
      },
    ])
    expect(templateToWeekEntries(expansion.matched, 'Monday', []).map(entry => entry.sortOrder)).toEqual([1, 2])
    expect(expansion.unmatched.map(item => item.name)).toEqual(['Missing Move'])
  })

  it('clamps oversized template entries to schema limits', () => {
    const oversized: WorkoutTemplate = {
      id: 'big', name: 'Big', description: '', focus: '',
      exercises: Array.from({ length: 3 }, () => ({ name: 'Back Squat', sets: 999, reps: 99999 })),
    }
    const expansion = expandWorkoutTemplate(oversized, [exercise(1, 'Back Squat')])
    const created = createSessionFromTemplate(oversized, expansion.matched)
    expect(created.exercises[0].sets).toHaveLength(50)
    expect(created.exercises[0].sets[0].reps).toBe(1000)
    const entries = templateToWeekEntries(expansion.matched, 'Monday', [])
    expect(entries[0].customSets).toBe(50)
    expect(entries[0].customReps).toBe('1000')
  })
})

describe('built-in templates', () => {
  it('ships original code-owned templates with unique ids and exercise entries', () => {
    expect(STRENGTH_TEMPLATES.length).toBeGreaterThanOrEqual(5)
    expect(new Set(STRENGTH_TEMPLATES.map(item => item.id)).size).toBe(STRENGTH_TEMPLATES.length)
    for (const item of STRENGTH_TEMPLATES) {
      expect(item.name.length).toBeGreaterThan(0)
      expect(item.description.length).toBeGreaterThan(0)
      expect(item.exercises.length).toBeGreaterThanOrEqual(3)
      expect(item.exercises.every(entry => entry.sets > 0 && entry.reps > 0)).toBe(true)
    }
    expect(getStrengthTemplate('builtin-full-body-foundations')?.name).toBe('Full Body Foundations')
    expect(getStrengthTemplate('missing')).toBeNull()
  })
})

describe('planner day prefills', () => {
  function slot(id: number, exerciseId: number, overrides: Partial<WorkoutSlot> = {}): WorkoutSlot {
    const ex = exercise(exerciseId, `Exercise ${exerciseId}`, { default_reps: '8-12', default_sets: 4 })
    return {
      id,
      user_id: 'user-1',
      week_start: '2026-12-28',
      weekday: 'Monday',
      exercise_id: exerciseId,
      custom_sets: null,
      custom_reps: null,
      notes: '',
      sort_order: id,
      completed: false,
      created_at: '2026-12-28T00:00:00Z',
      exercise: ex,
      ...overrides,
    }
  }

  it('creates exercises from slots in order, using custom hints and notes', () => {
    const slots = [
      slot(2, 20, { custom_sets: 5, custom_reps: '5', notes: 'Heavy' }),
      slot(1, 10),
    ]
    const result = createSessionFromPlanSlots(slots, 'Monday', {
      now: new Date('2026-12-28T08:00:00.000Z'),
      timezone: 'UTC',
      localDate: '2026-12-28',
    })
    expect(result.skippedDraftExercises).toEqual([])
    expect(result.session.name).toBe('Monday workout')
    expect(result.session.exercises.map(item => item.exerciseId)).toEqual([10, 20])
    expect(result.session.exercises[0].sets).toHaveLength(4)
    expect(result.session.exercises[0].sets[0].reps).toBe(8)
    expect(result.session.exercises[1].sets).toHaveLength(5)
    expect(result.session.exercises[1].sets[0].reps).toBe(5)
    expect(result.session.exercises[1].notes).toBe('Heavy')
  })

  it('skips unpublished draft exercises and reports them', () => {
    const slots = [
      slot(1, 10),
      slot(2, -1, { exercise_id: -1, exercise: exercise(-1, 'Draft Exercise') }),
    ]
    const result = createSessionFromPlanSlots(slots, 'Tuesday')
    expect(result.session.exercises.map(item => item.exerciseId)).toEqual([10])
    expect(result.skippedDraftExercises).toEqual(['Draft Exercise'])
    expect(result.session.name).toBe('Tuesday workout')
  })
})
