import { describe, expect, it } from 'vitest'
import {
  buildImportedSessions, defaultImportChoices, saveImportedSessions, suggestImportExerciseMapping,
} from './strengthImport'
import type { ImportedSession } from './importers/normalise'
import type { ExerciseLibraryItem, StrengthSessionInput } from '../types'

const LIBRARY: ExerciseLibraryItem[] = [
  {
    id: 7,
    name: 'Bench Press',
    description: '',
    exercise_type: 'upper_body',
    impact_areas: [],
    default_sets: 3,
    default_reps: '10',
    sort_order: 0,
    created_by: null,
    created_at: '',
  },
]

function parsed(): ImportedSession[] {
  return [{
    sourceKey: 'hevy:Workout 1:2026-12-30',
    name: 'Push day',
    notes: 'Good session',
    startedAt: '2026-12-30T18:00:00.000Z',
    endedAt: '2026-12-30T18:45:00.000Z',
    durationSec: 2700,
    timezone: 'UTC',
    localDate: '2026-12-30',
    exercises: [
      {
        sourceName: 'Bench Press',
        position: 0,
        notes: null,
        sets: [{
          position: 0, reps: 8, weightKg: 60, setKind: 'working',
          rpe: 8, durationSec: null, distanceM: null, note: null,
        }],
      },
      {
        sourceName: 'Mystery Press',
        position: 1,
        notes: 'New one',
        sets: [{
          position: 0, reps: 10, weightKg: 30, setKind: 'working',
          rpe: null, durationSec: null, distanceM: null, note: null,
        }],
      },
    ],
  }]
}

describe('strength import mapping and persistence', () => {
  it('pre-selects exact library matches and defaults unmatched exercises to new', () => {
    const suggestions = suggestImportExerciseMapping(parsed(), LIBRARY)
    const bench = suggestions.find(item => item.sourceName === 'Bench Press')
    const mystery = suggestions.find(item => item.sourceName === 'Mystery Press')
    expect(bench?.exactMatch?.id).toBe(7)
    expect(mystery?.exactMatch).toBeNull()

    const choices = defaultImportChoices(parsed(), LIBRARY)
    expect(choices['bench press']).toMatchObject({ action: 'existing', exerciseId: 7 })
    expect(choices['mystery press']).toMatchObject({ action: 'new', exerciseName: 'Mystery Press' })
  })

  it('builds validated sessions with deterministic source UIDs and skips unresolved exercises', () => {
    const ids = [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003',
      '10000000-0000-4000-8000-000000000004',
      '10000000-0000-4000-8000-000000000005',
      '10000000-0000-4000-8000-000000000006',
      '10000000-0000-4000-8000-000000000007',
    ]
    let cursor = 0
    const idFactory = () => ids[cursor++] ?? crypto.randomUUID()
    const choices = defaultImportChoices(parsed(), LIBRARY)
    const built = buildImportedSessions(parsed(), {
      choices,
      created: { 'mystery press': { id: 42, name: 'Mystery Press' } },
      now: new Date('2026-12-31T00:00:00Z'),
      timezone: 'UTC',
      idFactory,
    })
    expect(built.skipped).toEqual([])
    expect(built.sessions).toHaveLength(1)
    const session = built.sessions[0]
    expect(session.source).toBe('import')
    expect(session.sourceUid).toBe('hevy:Workout 1:2026-12-30')
    expect(session.durationSec).toBe(2700)
    expect(session.exercises.map(exercise => [exercise.exerciseId, exercise.exerciseName])).toEqual([
      [7, 'Bench Press'],
      [42, 'Mystery Press'],
    ])
    expect(session.exercises[1].notes).toBe('New one')

    // Same file/session key yields the same sourceUid regardless of ids/timestamps.
    const again = buildImportedSessions(parsed(), {
      choices,
      created: { 'mystery press': { id: 42, name: 'Mystery Press' } },
      now: new Date('2027-01-01T00:00:00Z'),
      timezone: 'UTC',
      idFactory: () => crypto.randomUUID(),
    })
    expect(again.sessions[0].sourceUid).toBe(session.sourceUid)

    const missing = buildImportedSessions(parsed(), {
      choices: { 'bench press': choices['bench press'] },
      idFactory,
    })
    expect(missing.sessions).toHaveLength(0)
    expect(missing.skipped[0].reason).toMatch(/Mystery Press/)
  })

  it('skips previously imported sessions and reports per-session results on partial failure', async () => {
    const choices = defaultImportChoices(parsed(), LIBRARY)
    const built = buildImportedSessions(parsed(), {
      choices,
      created: { 'mystery press': { id: 42, name: 'Mystery Press' } },
      now: new Date('2026-12-31T00:00:00Z'),
      timezone: 'UTC',
      idFactory: () => crypto.randomUUID(),
    })
    const session = built.sessions[0]

    const existing = [{ source: 'import', sourceUid: session.sourceUid }]
    const skipped = await saveImportedSessions([session], {
      existingSessions: existing,
      saveSession: async () => { throw new Error('should not save') },
    })
    expect(skipped).toMatchObject({ imported: 0, skipped: 1, failed: 0 })

    const saved: StrengthSessionInput[] = []
    const first = await saveImportedSessions([session], {
      existingSessions: [],
      saveSession: async value => { saved.push(value) },
    })
    expect(first).toMatchObject({ imported: 1, skipped: 0, failed: 0 })
    expect(saved).toHaveLength(1)

    // Re-running against the now-saved state skips (idempotent).
    const second = await saveImportedSessions([session], {
      existingSessions: saved.map(item => ({ source: item.source, sourceUid: item.sourceUid })),
      saveSession: async () => { throw new Error('should not save twice') },
    })
    expect(second).toMatchObject({ imported: 0, skipped: 1, failed: 0 })

    const failure = await saveImportedSessions([session], {
      existingSessions: [],
      saveSession: async () => { throw new Error('network down') },
    })
    expect(failure).toMatchObject({ imported: 0, skipped: 0, failed: 1 })
    expect(failure.sessions[0]).toMatchObject({ status: 'failed', reason: 'network down' })
  })
})
