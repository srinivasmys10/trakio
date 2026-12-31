import { describe, expect, it } from 'vitest'
import { createDataExport, type DataExportSnapshot } from './dataExport'
import {
  MAX_RESTORE_BYTES, RESTORE_SCHEMA_VERSION, applyDataRestore, parseDataRestore,
} from './dataRestore'

function fullSplit(focus = 'upper_body') {
  const days: Record<string, { enabled: boolean; focuses: string[]; count: number }> = {}
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
    days[day] = { enabled: day === 'Monday', focuses: [day === 'Monday' ? focus : 'full_body'], count: day === 'Monday' ? 4 : 3 }
  }
  return { v: 1, days }
}

function snapshot(): DataExportSnapshot {
  return {
    profile: {
      username: 'alex_lifts',
      preferredMode: 'paper',
      weekSplit: fullSplit('upper_body'),
    },
    workoutPlans: [{
      id: 1,
      weekStart: '2026-12-28',
      weekday: 'Monday',
      exerciseId: 10,
      customSets: 4,
      customReps: '8-10',
      notes: 'Pause at chest',
      sortOrder: 1,
      completedAt: null,
      createdAt: '2026-12-27T00:00:00Z',
    }],
    dayCompletions: [
      { id: 2, weekStart: '2026-12-28', weekday: 'Monday', completedAt: '2026-12-28T08:00:00Z' },
    ],
    exerciseLibraryOwned: [{
      id: 10,
      slug: 'incline-press',
      name: 'Incline Press',
      description: 'Press on an incline bench.',
      exerciseType: 'upper_body',
      impactAreas: ['chest'],
      primaryMuscles: ['chest'],
      secondaryMuscles: ['triceps'],
      equipment: ['barbell', 'dumbbell'],
      difficulty: 'intermediate',
      instructions: ['Press up under control.'],
      aliases: ['incline bench'],
      defaultSets: 3,
      defaultReps: '8-12',
      sortOrder: 5,
      isStarter: false,
      archivedAt: null,
      createdAt: '2026-12-20T00:00:00Z',
    }],
    savedWeekSplits: [{
      id: '10000000-0000-4000-8000-000000000010',
      name: 'Autumn block',
      days: fullSplit('lower_body').days,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    }],
    modeState: {
      paper: { notes: 'Keep it simple' },
    },
    bodyMeasurements: [{
      id: '10000000-0000-4000-8000-000000000020',
      measuredOn: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondaryValue: null,
      unit: 'kg',
      side: null,
      note: null,
      createdAt: '2026-12-31T07:00:00Z',
    }],
    strengthSessions: [{
      id: '10000000-0000-4000-8000-000000000601',
      name: 'Upper A',
      notes: null,
      startedAt: '2026-12-31T07:00:00.000Z',
      endedAt: '2026-12-31T07:45:00.000Z',
      durationSec: 2700,
      timezone: 'UTC',
      localDate: '2026-12-31',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-12-31T07:46:00.000Z',
      exercises: [{
        id: '10000000-0000-4000-8000-000000000602',
        exerciseId: 10,
        exerciseName: 'Bench Press',
        position: 0,
        notes: 'Slow eccentric',
        restSec: 120,
        sets: [{
          id: '10000000-0000-4000-8000-000000000603',
          position: 0,
          reps: 8,
          weightKg: 60,
          setKind: 'working',
          rpe: 8,
          rir: null,
          durationSec: null,
          distanceM: null,
          repsLeft: null,
          repsRight: null,
          note: 'felt solid',
        }],
      }],
    }],
    gymPlaces: [{
      id: '10000000-0000-4000-8000-000000000701',
      name: 'Home rack',
      equipment: ['barbell', 'dumbbell'],
      plates: [20, 15, 10, 5, 2.5, 1.25],
      barKg: 20,
      dumbbellsKg: [10, 15, 20],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }],
  }
}

function exportedText(overrides: Partial<DataExportSnapshot> = {}): string {
  const result = createDataExport({ ...snapshot(), ...overrides }, {
    appVersion: '1.5.0',
    exportedAt: '2026-12-31T09:30:00Z',
  })
  if (!result.ok) throw new Error(result.error)
  return result.json
}

describe('Trakio JSON restore parsing', () => {
  it('round-trips a real v1 export with all counts preserved', () => {
    const result = parseDataRestore(exportedText(), 'trakio-export.json')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.preview.schemaVersion).toBe(RESTORE_SCHEMA_VERSION)
    expect(result.preview.counts).toEqual({
      workoutPlans: 1,
      dayCompletions: 1,
      exercises: 1,
      savedSplits: 1,
      modeState: 1,
      bodyMeasurements: 1,
      strengthSessions: 1,
      gymPlaces: 1,
    })
    expect(result.preview.profile?.preferredMode).toBe('paper')
    expect(result.preview.strengthSessions[0].exercises[0].notes).toBe('Slow eccentric')
    expect(result.preview.strengthSessions[0].exercises[0].sets[0].note).toBe('felt solid')
    expect(result.preview.gymPlaces[0]).toMatchObject({ name: 'Home rack', barKg: 20, plates: [20, 15, 10, 5, 2.5, 1.25] })
    expect(result.preview.warnings).toEqual([])
    // Usernames are preview metadata only and never restored as credentials.
    expect(result.preview.exercises[0].name).toBe('Incline Press')
  })

  it('accepts minimal exports with optional sections omitted and warns on unknown modes', () => {
    const minimal = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-12-31T09:30:00Z',
      appVersion: '1.5.0',
      data: {
        profile: null,
        workoutPlans: [],
        dayCompletions: [],
        exerciseLibraryOwned: [],
        savedWeekSplits: [],
        modeState: { paper: {}, future_mode: {} },
      },
    })
    const result = parseDataRestore(minimal)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.preview.counts.strengthSessions).toBe(0)
    expect(result.preview.counts.modeState).toBe(1)
    expect(result.preview.warnings.join(' ')).toMatch(/unknown mode/)
  })

  it('rejects malformed, unsupported, oversized and unsafe backups before writing', () => {
    expect(parseDataRestore('not json')).toEqual({ ok: false, error: 'That file isn’t valid JSON.' })
    expect(parseDataRestore('[]')).toEqual({ ok: false, error: 'That backup is not a Trakio export.' })
    expect(parseDataRestore(JSON.stringify({ schemaVersion: 2 }))).toMatchObject({ ok: false })
    expect(parseDataRestore('x'.repeat(MAX_RESTORE_BYTES + 1))).toMatchObject({ ok: false })

    const unsafe = exportedText().replace(/"schemaVersion":\s*1/, '"__proto__": {"polluted": true}, "schemaVersion": 1')
    expect(parseDataRestore(unsafe)).toEqual({ ok: false, error: 'That backup contains unsupported keys.' })

    const badDate = exportedText({
      workoutPlans: [{ ...snapshot().workoutPlans[0], weekStart: '2026-13-99' }],
    })
    expect(parseDataRestore(badDate)).toMatchObject({ ok: false })

    const badExercise = JSON.parse(exportedText())
    badExercise.data.exerciseLibraryOwned[0].id = 'not-a-number'
    expect(parseDataRestore(JSON.stringify(badExercise))).toMatchObject({ ok: false })

    const badSession = JSON.parse(exportedText())
    badSession.data.strengthSessions[0].endedAt = 'yesterday'
    expect(parseDataRestore(JSON.stringify(badSession))).toMatchObject({ ok: false })

    const badMeasurement = JSON.parse(exportedText())
    badMeasurement.data.bodyMeasurements[0].value = 'heavy'
    expect(parseDataRestore(JSON.stringify(badMeasurement))).toMatchObject({ ok: false })

    const badPlace = JSON.parse(exportedText())
    badPlace.data.gymPlaces[0].equipment = ['banana']
    expect(parseDataRestore(JSON.stringify(badPlace))).toMatchObject({ ok: false })

    const duplicatePlace = JSON.parse(exportedText())
    duplicatePlace.data.gymPlaces.push(duplicatePlace.data.gymPlaces[0])
    expect(parseDataRestore(JSON.stringify(duplicatePlace))).toEqual({ ok: false, error: 'That backup has duplicate gym place ids.' })

    const missingSection = JSON.parse(exportedText())
    delete missingSection.data.workoutPlans
    expect(parseDataRestore(JSON.stringify(missingSection))).toEqual({
      ok: false,
      error: 'That backup is missing a data section.',
    })
  })

  it('requires explicit confirmation for replace mode and never starts writes otherwise', async () => {
    const parsed = parseDataRestore(exportedText())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    await expect(applyDataRestore(parsed.preview, { mode: 'replace' }))
      .rejects.toThrow('Replacing existing data needs explicit confirmation.')
  })
})
