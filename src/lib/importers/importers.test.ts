import { describe, expect, it, vi } from 'vitest'
import hevyBasicCsv from './__fixtures__/hevy-basic.csv?raw'
import hevyLbsVariantCsv from './__fixtures__/hevy-lbs-variant.csv?raw'
import strongBasicCsv from './__fixtures__/strong-basic.csv?raw'
import strongUnitsCsv from './__fixtures__/strong-units.csv?raw'
import {
  detectImportFormat, MAX_IMPORT_BYTES, parseHevyCsv, parseStrongCsv, parseWorkoutImport,
  readImportFile, stableHash,
} from './index'
import {
  buildImportedSessions, defaultImportChoices, saveImportedSessions, suggestImportExerciseMapping,
} from '../strengthImport'
import type { ExerciseLibraryItem } from '../../types'

const fixtures: Record<string, string> = {
  'hevy-basic.csv': hevyBasicCsv,
  'hevy-lbs-variant.csv': hevyLbsVariantCsv,
  'strong-basic.csv': strongBasicCsv,
  'strong-units.csv': strongUnitsCsv,
}
const fixture = (name: string) => fixtures[name]

const library: ExerciseLibraryItem[] = [
  {
    id: 1, name: 'Bench Press', description: '', exercise_type: 'upper_body', impact_areas: [],
    default_sets: 3, default_reps: '8-12', sort_order: 0, created_by: null, created_at: '',
    equipment: ['barbell'], aliases: ['Barbell Bench Press'],
  },
  {
    id: 2, name: 'Deadlift', description: '', exercise_type: 'lower_body', impact_areas: [],
    default_sets: 3, default_reps: '5', sort_order: 0, created_by: null, created_at: '',
  },
]

describe('Hevy CSV parser', () => {
  it('parses quoted cells, sessions, exercises, sets, RPE and notes', () => {
    const result = parseHevyCsv(fixture('hevy-basic.csv'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.format).toBe('hevy-csv')
    expect(result.sessions).toHaveLength(1)
    const session = result.sessions[0]
    expect(session.name).toBe('Push Day')
    expect(session.localDate).toBe('2026-12-20')
    expect(session.durationSec).toBe(4500)
    expect(session.notes).toBe('Morning session')
    expect(session.exercises).toHaveLength(2)
    expect(session.exercises[0].sourceName).toBe('Bench Press')
    expect(session.exercises[0].sets.map(s => [s.reps, s.weightKg, s.setKind, s.rpe])).toEqual([
      [10, 40, 'warmup', 6],
      [5, 80, 'working', 8.5],
      [5, 80, 'failure', 9],
    ])
    expect(session.exercises[1].sourceName).toBe('Incline, Dumbbell Press')
    // Deterministic source key for idempotent re-import.
    expect(session.sourceKey).toMatch(/^hevy:[0-9a-f]{16}:0$/)
    expect(parseHevyCsv(fixture('hevy-basic.csv'))).toMatchObject({ ok: true, sessions: [{ sourceKey: session.sourceKey }] })
  })

  it('handles header variants, lbs conversion and set order sorting', () => {
    const result = parseHevyCsv(fixture('hevy-lbs-variant.csv'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const sets = result.sessions[0].exercises[0].sets
    expect(sets).toHaveLength(2)
    expect(sets[0].weightKg).toBeCloseTo(102.058, 2)
    expect(sets[1].setKind).toBe('drop')
    expect(result.sessions[0].timezone).toBe('UTC')
  })

  it('skips invalid rows with warnings and rejects malformed files', () => {
    const badRows = [
      'title,start_time,exercise_title,set_index,weight_kg,reps',
      'Leg Day,not-a-date,Squat,1,100,5',
      'Leg Day,2026-12-22 10:00:00,,1,100,5',
      'Leg Day,2026-12-22 10:00:00,Squat,2,nope,5',
      'Leg Day,2026-12-22 10:00:00,Squat,3,100,invalid',
      'Leg Day,2026-12-22 10:00:00,Squat,1,100,5',
    ].join('\n')
    const result = parseHevyCsv(badRows)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.sessions[0].exercises[0].sets).toHaveLength(1)
    expect(result.skippedRows).toBe(4)
    expect(result.warnings.length).toBeGreaterThanOrEqual(4)

    expect(parseHevyCsv('title,start_time\na,b')).toMatchObject({ ok: false })
    expect(parseHevyCsv('title,start_time,exercise_title\n"unclosed,2026-01-01,Press')).toMatchObject({ ok: false })
    expect(parseHevyCsv('__proto__,start_time,exercise_title\na,2026-01-01,Press')).toMatchObject({ ok: false })
    expect(parseHevyCsv('title,start_time,exercise_title\nWorkout,2026-01-01,Press')).toMatchObject({ ok: false })
  })
})

describe('Strong CSV parser', () => {
  it('parses workout name, duration, exercises, notes and set order', () => {
    const result = parseStrongCsv(fixture('strong-basic.csv'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.format).toBe('strong-csv')
    expect(result.sessions).toHaveLength(1)
    const session = result.sessions[0]
    expect(session.name).toBe('Pull Day')
    expect(session.localDate).toBe('2026-12-21')
    expect(session.durationSec).toBe(3300)
    expect(session.exercises.map(e => e.sourceName)).toEqual(['Deadlift', 'Row'])
    expect(session.exercises[0].sets.map(s => [s.weightKg, s.reps, s.rpe])).toEqual([[100, 5, 8], [140, 3, 9]])
    expect(session.exercises[0].sets[1].note).toBe('Belt, nice')
    expect(session.sourceKey).toMatch(/^strong:[0-9a-f]{16}:0$/)
  })

  it('handles lbs/unit headers, distances and seconds', () => {
    const result = parseStrongCsv(fixture('strong-units.csv'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const sets = result.sessions[0].exercises[0].sets
    expect(sets[0].weightKg).toBeCloseTo(4.5359, 3)
    expect(sets[0].distanceM).toBe(2500)
    expect(sets[0].durationSec).toBe(900)
  })

  it('rejects invalid dates/numbers safely', () => {
    const csv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps',
      '2026-02-30,Bad Day,Press,1,100,5',
      '2026-12-23,,Press,1,abc,5',
      '2026-12-23,Good Day,Press,1,80,5',
    ].join('\n')
    const result = parseStrongCsv(csv)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.sessions).toHaveLength(1)
    expect(result.skippedRows).toBe(2)
    expect(parseStrongCsv('Date,Exercise Name,Reps\n2026-01-01,Press,5')).toMatchObject({ ok: true })
    expect(parseStrongCsv('Date,Exercise Name\nnot-date,Press')).toMatchObject({ ok: false })
  })
})

describe('format detection and file guards', () => {
  it('detects Hevy, Strong, Trakio and unknown content', () => {
    expect(detectImportFormat(fixture('hevy-basic.csv'))).toBe('hevy-csv')
    expect(detectImportFormat(fixture('strong-basic.csv'))).toBe('strong-csv')
    expect(detectImportFormat('{"schemaVersion":1,"data":{}}')).toBe('trakio-json')
    expect(detectImportFormat('a,b,c\n1,2,3')).toBe('unknown')
    expect(parseWorkoutImport('{"schemaVersion":1,"data":{}}')).toMatchObject({ ok: false })
  })

  it('rejects oversized files before parsing', () => {
    const huge = 'x'.repeat(MAX_IMPORT_BYTES + 1)
    expect(parseWorkoutImport(huge)).toEqual({ ok: false, error: expect.stringContaining('10 MB') })
    expect(parseHevyCsv(huge)).toMatchObject({ ok: false })
  })

  it('uses content hash and file size guard when reading a File-like object', async () => {
    expect(stableHash('abc')).toBe(stableHash('abc'))
    expect(stableHash('abc')).not.toBe(stableHash('abd'))
    expect(await readImportFile({ size: 10, text: async () => 'hello' })).toEqual({ ok: true, text: 'hello' })
    expect(await readImportFile({ size: MAX_IMPORT_BYTES + 1, text: async () => '' })).toMatchObject({ ok: false })
    expect(await readImportFile({ size: 1, text: async () => { throw new Error('nope') } })).toEqual({ ok: false, error: 'That file couldn’t be read.' })
  })
})

describe('strength import mapping and building', () => {
  const parsed = () => {
    const result = parseHevyCsv(fixture('hevy-basic.csv'))
    if (!result.ok) throw new Error('fixture failed')
    return result.sessions
  }

  it('suggests matches and defaults unmatched exercises to creating a new one', () => {
    const sessions = parsed()
    const suggestions = suggestImportExerciseMapping(sessions, library)
    expect(suggestions.find(s => s.sourceName === 'Bench Press')?.exactMatch?.id).toBe(1)
    const unmatched = suggestions.find(s => s.sourceName === 'Incline, Dumbbell Press')
    expect(unmatched?.exactMatch).toBeNull()
    const choices = defaultImportChoices(sessions, library)
    expect(choices['bench press']).toMatchObject({ action: 'existing', exerciseId: 1 })
    expect(choices['incline dumbbell press'].action).toBe('new')
  })

  it('builds validated sessions with source=import and deterministic sourceUid', () => {
    const sessions = parsed()
    const choices = defaultImportChoices(sessions, library)
    choices['incline dumbbell press'] = {
      key: 'incline dumbbell press', action: 'existing', exerciseId: 2, exerciseName: 'Deadlift',
    }
    let counter = 0
    const idFactory = () => {
      counter += 1
      return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`
    }
    const built = buildImportedSessions(sessions, { choices, idFactory, timezone: 'Europe/London', now: new Date('2026-12-31T00:00:00Z') })
    expect(built.skipped).toEqual([])
    expect(built.sessions).toHaveLength(1)
    const session = built.sessions[0]
    expect(session.source).toBe('import')
    expect(session.sourceUid).toBe(sessions[0].sourceKey)
    expect(session.timezone).toBe('Europe/London')
    expect(session.exercises).toHaveLength(2)
    expect(session.exercises[0].exerciseId).toBe(1)
    expect(session.exercises[0].sets).toHaveLength(3)
  })

  it('skips sessions with unresolved exercise choices', () => {
    const sessions = parsed()
    const choices = defaultImportChoices(sessions, library)
    choices['incline dumbbell press'] = { key: 'incline dumbbell press', action: 'new', exerciseName: 'Incline Dumbbell Press' }
    const built = buildImportedSessions(sessions, { choices })
    expect(built.sessions).toHaveLength(0)
    expect(built.skipped[0].reason).toContain('Incline')
  })

  it('saves each session once and skips already-imported sourceUids', async () => {
    const sessions = parsed()
    const choices = defaultImportChoices(sessions, library)
    choices['incline dumbbell press'] = { key: 'incline dumbbell press', action: 'existing', exerciseId: 2, exerciseName: 'Deadlift' }
    const built = buildImportedSessions(sessions, { choices })
    const save = vi.fn(async () => undefined)
    const first = await saveImportedSessions(built.sessions, { existingSessions: [], saveSession: save })
    expect(first).toMatchObject({ imported: 1, skipped: 0, failed: 0 })
    expect(first.sessions[0].status).toBe('imported')
    expect(save).toHaveBeenCalledTimes(1)

    const second = await saveImportedSessions(built.sessions, {
      existingSessions: [{ source: 'import', sourceUid: built.sessions[0].sourceUid }],
      saveSession: save,
    })
    expect(second).toMatchObject({ imported: 0, skipped: 1, failed: 0 })
    expect(second.sessions[0]).toMatchObject({ status: 'skipped', reason: 'Already imported.' })
    expect(save).toHaveBeenCalledTimes(1)
  })
})
