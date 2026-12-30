import { describe, expect, it } from 'vitest'
import {
  DATA_EXPORT_SCHEMA_VERSION, MAX_DATA_EXPORT_BYTES, createDataExport,
  exportFileName, sanitizeExportSnapshot, type DataExportSnapshot,
} from './dataExport'

const baseSnapshot: DataExportSnapshot = {
  profile: {
    username: 'alex_lifts',
    preferredMode: 'paper',
    weekSplit: { v: 1, days: { Monday: { enabled: true, focuses: ['upper_body'], count: 4 } } },
  },
  workoutPlans: [
    {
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
    },
  ],
  dayCompletions: [
    { id: 2, weekStart: '2026-12-28', weekday: 'Monday', completedAt: '2026-12-28T08:00:00Z' },
  ],
  exerciseLibraryOwned: [
    {
      id: 10,
      slug: 'incline-press',
      name: 'Incline Press',
      description: 'Press on an incline bench.',
      exerciseType: 'upper_body',
      impactAreas: ['chest', 'shoulders'],
      primaryMuscles: ['chest'],
      secondaryMuscles: ['shoulders', 'triceps'],
      equipment: ['barbell', 'bench'],
      difficulty: 'intermediate',
      instructions: ['Set the bench angle.', 'Press up under control.'],
      aliases: ['incline bench'],
      defaultSets: 3,
      defaultReps: '8-12',
      sortOrder: 5,
      isStarter: false,
      archivedAt: null,
      createdAt: '2026-12-20T00:00:00Z',
    },
  ],
  savedWeekSplits: [
    {
      id: 'split-1',
      name: 'Autumn block',
      days: { Monday: { enabled: true, focuses: ['lower_body'], count: 4 } },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
  ],
  modeState: {
    paper: { notes: 'Keep it simple' },
      gauge: { checkIns: {} },
  },
  bodyMeasurements: [
    {
      id: '10000000-0000-4000-8000-000000000001',
      measuredOn: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondaryValue: null,
      unit: 'kg',
      side: null,
      note: null,
      createdAt: '2026-12-31T07:00:00Z',
    },
  ],
  strengthSessions: [
    {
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
        notes: null,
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
    },
  ],
}

const options = { appVersion: '1.5.0', exportedAt: '2026-12-31T09:30:00Z' }

describe('data export v1', () => {
  it('writes the versioned, human-readable document and round-trips counts', () => {
    const result = createDataExport(baseSnapshot, options)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.fileName).toBe('trakio-export-2026-12-31.json')
    expect(result.document.schemaVersion).toBe(DATA_EXPORT_SCHEMA_VERSION)
    expect(result.document.exportedAt).toBe('2026-12-31T09:30:00.000Z')
    expect(result.document.appVersion).toBe('1.5.0')
    expect(result.json).toContain('\n  "schemaVersion": 1,')
    const parsed = JSON.parse(result.json) as typeof result.document
    expect(parsed.data.workoutPlans).toHaveLength(1)
    expect(parsed.data.dayCompletions).toHaveLength(1)
    expect(parsed.data.exerciseLibraryOwned).toHaveLength(1)
    expect(parsed.data.savedWeekSplits).toHaveLength(1)
    expect(parsed.data.modeState).toEqual(baseSnapshot.modeState)
    expect(parsed.data.bodyMeasurements).toHaveLength(1)
    expect(parsed.data.strengthSessions).toHaveLength(1)
    expect(parsed.data.strengthSessions?.[0]?.exercises[0]?.sets[0]?.reps).toBe(8)
    expect(parsed.data.exerciseLibraryOwned[0]?.aliases).toEqual(['incline bench'])
  })

  it('never serializes tokens, account ids or unexpected row fields', () => {
    const leaky = {
      ...baseSnapshot,
      profile: {
        ...baseSnapshot.profile!,
        access_token: 'secret-token',
        id: 'user-uuid',
        email: 'private@example.test',
      },
      workoutPlans: [{ ...baseSnapshot.workoutPlans[0]!, user_id: 'user-uuid', client_mutation_id: 'mutation-id' }],
      exerciseLibraryOwned: [{ ...baseSnapshot.exerciseLibraryOwned[0]!, created_by: 'user-uuid', client_mutation_id: 'mutation-id' }],
      strengthSessions: [{
        ...baseSnapshot.strengthSessions![0]!,
        user_id: 'user-uuid',
        client_mutation_id: 'mutation-id',
        exercises: [{
          ...baseSnapshot.strengthSessions![0]!.exercises[0]!,
          user_id: 'user-uuid',
          session_id: 'session-id',
          sets: [{
            ...baseSnapshot.strengthSessions![0]!.exercises[0]!.sets[0]!,
            user_id: 'user-uuid',
            session_exercise_id: 'se-id',
          }],
        }],
      }],
    } as unknown as DataExportSnapshot
    const result = createDataExport(leaky, options)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const serialized = result.json
    expect(serialized).not.toContain('secret-token')
    expect(serialized).not.toContain('private@example.test')
    expect(serialized).not.toContain('user-uuid')
    expect(serialized).not.toContain('mutation-id')
    expect(serialized).not.toContain('access_token')
    expect(serialized).not.toContain('created_by')
    expect(serialized).not.toContain('user_id')
  })

  it('omits saved mode state first when over the size cap, then fails safely', () => {
    const largeMode = { blob: 'x'.repeat(3000) }
    const withMode: DataExportSnapshot = {
      ...baseSnapshot,
      bodyMeasurements: [],
      modeState: { paper: largeMode },
    }
    const baseline = createDataExport({ ...withMode, modeState: {} }, options)
    expect(baseline.ok).toBe(true)
    if (!baseline.ok) return
    const cap = baseline.byteLength + 1000

    const trimmed = createDataExport(withMode, { ...options, maxBytes: cap })
    expect(trimmed.ok).toBe(true)
    if (!trimmed.ok) return
    expect(trimmed.document.data.modeState).toBeUndefined()
    expect(trimmed.warnings).toHaveLength(1)
    expect(trimmed.json).not.toContain('xxxx')

    const tooSmall = createDataExport(baseSnapshot, { ...options, maxBytes: 100 })
    expect(tooSmall.ok).toBe(false)
    if (tooSmall.ok) return
    expect(tooSmall.error).toContain('export limit')

    // After mode state is dropped, body measurements are the next optional section to go.
    const bigBody: DataExportSnapshot = {
      ...baseSnapshot,
      modeState: {},
      strengthSessions: [],
      bodyMeasurements: [{
        ...baseSnapshot.bodyMeasurements![0],
        note: 'b'.repeat(3000),
      }],
    }
    const withoutBody = createDataExport(bigBody, { ...options, maxBytes: baseline.byteLength + 1000 })
    expect(withoutBody.ok).toBe(true)
    if (!withoutBody.ok) return
    expect(withoutBody.document.data.bodyMeasurements).toBeUndefined()
    expect(withoutBody.warnings).toEqual([
      expect.stringContaining('Body measurements were omitted'),
    ])
  })

  it('omits strength history before body measurements when over the size cap', () => {
    const withLargeSessions: DataExportSnapshot = {
      ...baseSnapshot,
      modeState: {},
      bodyMeasurements: [],
      strengthSessions: [{
        ...baseSnapshot.strengthSessions![0]!,
        notes: 's'.repeat(3000),
      }],
    }
    const base = createDataExport({ ...withLargeSessions, strengthSessions: [] }, options)
    expect(base.ok).toBe(true)
    if (!base.ok) return
    const capped = createDataExport(withLargeSessions, { ...options, maxBytes: base.byteLength + 500 })
    expect(capped.ok).toBe(true)
    if (!capped.ok) return
    expect(capped.document.data.strengthSessions).toBeUndefined()
    expect(capped.warnings[0]).toContain('Strength workout history was omitted')
  })

  it('excludes optional mode state when requested and validates metadata', () => {
    const result = createDataExport(baseSnapshot, { ...options, includeModeState: false })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.document.data.modeState).toBeUndefined()

    expect(createDataExport(baseSnapshot, { appVersion: '  ', exportedAt: options.exportedAt }).ok).toBe(false)
    expect(createDataExport(baseSnapshot, { ...options, maxBytes: Number.NaN }).ok).toBe(false)
  })

  it('handles empty snapshots and ignores unsafe mode keys', () => {
    const clean = sanitizeExportSnapshot({
      profile: null,
      workoutPlans: [],
      dayCompletions: [],
      exerciseLibraryOwned: [],
      savedWeekSplits: [],
      modeState: JSON.parse('{"__proto__":{"polluted":true},"paper":{"ok":true}}') as Record<string, never>,
    })
    expect(Object.keys(clean.modeState)).toEqual(['paper'])

    const result = createDataExport({
      profile: null,
      workoutPlans: [],
      dayCompletions: [],
      exerciseLibraryOwned: [],
      savedWeekSplits: [],
    }, options)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.byteLength).toBeLessThan(MAX_DATA_EXPORT_BYTES)
      expect(result.document.data.profile).toBeNull()
    }
    expect(exportFileName(new Date('2027-01-05T12:00:00Z'))).toBe('trakio-export-2027-01-05.json')
  })
})
