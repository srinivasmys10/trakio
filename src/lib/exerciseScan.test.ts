import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SCAN_REPS, DEFAULT_SCAN_SETS,
  clampScanSets, createScanRows, matchScannedExercise, normalizeExerciseName,
  parseExerciseListText, parseImpactAreaList, resolveScanSelection,
} from './exerciseScan'
import type { ExerciseLibraryItem, ExerciseType } from '../types'

let nextId = 1
function ex(name: string, type: ExerciseType = 'upper_body'): ExerciseLibraryItem {
  return {
    id: nextId++,
    name,
    description: '',
    exercise_type: type,
    impact_areas: [],
    default_sets: 3,
    default_reps: '10',
    sort_order: 0,
    created_by: null,
    created_at: '2026-01-01T00:00:00Z',
  }
}

describe('parseExerciseListText', () => {
  it('parses one exercise per line with bullets, numbering and checkboxes', () => {
    const parsed = parseExerciseListText([
      '- Bench Press 3x10',
      '2. Barbell Squat 4 x 8',
      '[x] Pull-up',
      '☑ Plank 3 x 30 sec',
      '',
      '• Overhead Press 3 sets of 10 reps',
    ].join('\n'))

    expect(parsed.items.map(item => item.name)).toEqual([
      'Bench Press', 'Barbell Squat', 'Pull-up', 'Plank', 'Overhead Press',
    ])
    expect(parsed.items.map(item => item.sets)).toEqual([3, 4, null, 3, 3])
    expect(parsed.items.map(item => item.reps)).toEqual(['10', '8', null, '30 sec', '10'])
    expect(parsed.warnings).toEqual([])
  })

  it('understands ranges, AMRAP, minutes, semicolons and reps-only lines', () => {
    const parsed = parseExerciseListText(
      'Row 3 × 8–12; Run 20 min\nSprint 3xAMRAP\nPush-ups 15 reps\nDeadlift 4 x 5 each side',
    )

    expect(parsed.items.map(item => [item.name, item.sets, item.reps])).toEqual([
      ['Row', 3, '8-12'],
      ['Run', null, '20 min'],
      ['Sprint', 3, 'AMRAP'],
      ['Push-ups', null, '15'],
      ['Deadlift', 4, '5 each side'],
    ])
  })

  it('clamps out-of-range sets with a warning and skips nameless set/rep lines', () => {
    const parsed = parseExerciseListText('Curl 25x10\n12 x 8')

    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0].name).toBe('Curl')
    expect(parsed.items[0].sets).toBe(20)
    expect(parsed.items[0].warnings[0]).toMatch(/Sets adjusted to 20/)
    expect(parsed.warnings.some(warning => /no exercise name/i.test(warning))).toBe(true)
  })

  it('returns no items and no throw for empty input', () => {
    expect(parseExerciseListText('   \n\n')).toEqual({ items: [], warnings: [] })
  })
})

describe('matching library exercises', () => {
  const library = [ex('Bench Press'), ex('Incline Dumbbell Press'), ex('Pull-up'), ex('Plank', 'core')]

  it('normalizes punctuation, casing and accents', () => {
    expect(normalizeExerciseName('  Pull-Up! ')).toBe('pull up')
    expect(normalizeExerciseName('Café Press')).toBe('cafe press')
  })

  it('auto-matches exact normalized names only', () => {
    const exact = matchScannedExercise('bench press!', library)
    expect(exact.match?.name).toBe('Bench Press')
    expect(exact.confidence).toBe(1)

    const fuzzy = matchScannedExercise('Bench Pres', library)
    expect(fuzzy.match).toBeNull()
    expect(fuzzy.suggestions.map(item => item.name)).toContain('Bench Press')
  })

  it('pulls up normalized names like "pull up" to "Pull-up"', () => {
    expect(matchScannedExercise('pull up', library).match?.name).toBe('Pull-up')
  })

  it('builds review rows with defaults and exact matches', () => {
    const rows = createScanRows(
      parseExerciseListText('Bench Press 4x8\nCable Fly 3x12').items,
      library,
      'row',
    )

    expect(rows.map(row => row.id)).toEqual(['row-0', 'row-1'])
    expect(rows[0]).toMatchObject({
      name: 'Bench Press', sets: 4, reps: '8', include: true,
      matchId: rows[0].matchId, exerciseType: 'other',
    })
    expect(rows[0].matchId).not.toBeNull()
    expect(rows[1]).toMatchObject({ name: 'Cable Fly', matchId: null })

    const plain = createScanRows([{ name: 'New Move', sets: null, reps: null, sourceLine: 'New Move', warnings: [] }], library)
    expect(plain[0].sets).toBe(DEFAULT_SCAN_SETS)
    expect(plain[0].reps).toBe(DEFAULT_SCAN_REPS)
  })
})

describe('resolving a reviewed selection', () => {
  const library = [ex('Bench Press'), ex('Squat'), ex('Plank', 'core')]

  it('splits matched ids from new exercises and skips excluded/duplicate/already-planned rows', () => {
    const rows = createScanRows(
      parseExerciseListText('Bench Press\nSquat\nCurl\nCurl\nNew Move\nPlank').items,
      library,
    )
    // Bench Press and Squat map to ids; mark Bench Press already planned.
    const benchId = rows[0].matchId!
    rows[1].include = false
    rows[2].matchId = null
    rows[3].matchId = null
    rows[4].matchId = null
    rows[4].sets = 99
    rows[4].reps = '12'
    rows[4].exerciseType = 'core'
    rows[4].impactAreasText = 'core, abs, core'
    rows[5].matchId = null

    const selection = resolveScanSelection(rows, [benchId])

    expect(selection.matchedIds).toEqual([])
    expect(selection.newExercises.map(item => item.name)).toEqual(['Curl', 'New Move', 'Plank'])
    expect(selection.newExercises[1]).toMatchObject({
      sets: 20, reps: '12', exerciseType: 'core', impactAreas: ['core', 'abs'],
    })
    expect(selection.readyCount).toBe(3)
    expect(selection.alreadyPlannedCount).toBe(1)
    expect(selection.rows.map(row => row.reason)).toEqual([
      'already-planned', 'excluded', null, 'duplicate', null, null,
    ])
  })

  it('dedupes matched ids and treats blank new names as empty', () => {
    const rows = createScanRows(
      parseExerciseListText('Bench Press\nbench press\n').items,
      library,
    )
    rows.push({
      id: 'blank', sourceLine: '', name: '   ', sets: 3, reps: '10', include: true,
      matchId: null, exerciseType: 'other', impactAreasText: '', warnings: [],
    })

    const selection = resolveScanSelection(rows, [])

    expect(selection.matchedIds).toHaveLength(1)
    expect(selection.newExercises).toHaveLength(0)
    expect(selection.readyCount).toBe(1)
    expect(selection.rows[1].reason).toBe('duplicate')
    expect(selection.rows[2].reason).toBe('empty-name')
  })
})

describe('small scan utilities', () => {
  it('clamps sets and parses impact areas', () => {
    expect(clampScanSets(Number.NaN)).toBe(DEFAULT_SCAN_SETS)
    expect(clampScanSets(0)).toBe(1)
    expect(clampScanSets(42)).toBe(20)
    expect(parseImpactAreaList(' chest, Triceps, chest ,, ')).toEqual(['chest', 'Triceps'])
  })
})
