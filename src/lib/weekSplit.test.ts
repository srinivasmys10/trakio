import { describe, expect, it } from 'vitest'
import type { ExerciseLibraryItem, ExerciseType } from '../types'
import type { MarathonPlanDefinition, SessionType } from '../data/marathonPlan'
import {
  DEFAULT_SPLIT, SPLIT_PRESETS, buildDayPicks, buildWeekPicks, emptyPicks, focusShares, groupLoad,
  matchingPreset, overlapWarnings, parseSplit, picksToAdd, rebuildDay, runConflicts, serializeSplit,
  splitFromPreset, swapDays, swapPick, workedGroups, type WeekBuildContext,
} from './weekSplit'

let nextId = 1
function ex(name: string, exercise_type: ExerciseType, impact_areas: string[]): ExerciseLibraryItem {
  return {
    id: nextId++, name, description: '', exercise_type, impact_areas,
    default_sets: 3, default_reps: '10', sort_order: nextId, created_by: null, created_at: '2026-01-01T00:00:00Z',
  }
}

const library: ExerciseLibraryItem[] = [
  ex('Bench Press', 'upper_body', ['chest', 'triceps']),
  ex('Incline Press', 'upper_body', ['chest', 'shoulders']),
  ex('Chest Fly', 'upper_body', ['chest']),
  ex('Push-up', 'upper_body', ['chest', 'triceps']),
  ex('Overhead Press', 'upper_body', ['shoulders', 'triceps']),
  ex('Lateral Raise', 'upper_body', ['shoulders']),
  ex('Arnold Press', 'upper_body', ['shoulders']),
  ex('Tricep Pushdown', 'upper_body', ['triceps']),
  ex('Dips', 'upper_body', ['triceps', 'chest']),
  ex('Pull-up', 'upper_body', ['lats', 'biceps']),
  ex('Barbell Row', 'upper_body', ['back', 'biceps']),
  ex('Face Pull', 'upper_body', ['upper back', 'shoulders']),
  ex('Bicep Curl', 'upper_body', ['biceps']),
  ex('Hammer Curl', 'upper_body', ['biceps', 'forearms']),
  ex('Preacher Curl', 'upper_body', ['biceps']),
  ex('Squat', 'lower_body', ['quads', 'glutes']),
  ex('Deadlift', 'lower_body', ['hamstrings', 'back']),
  ex('Lunge', 'lower_body', ['quads', 'glutes']),
  ex('Leg Curl', 'lower_body', ['hamstrings']),
  ex('Calf Raise', 'lower_body', ['calves']),
  ex('Hip Thrust', 'lower_body', ['glutes']),
  ex('Plank', 'core', ['core', 'abs']),
  ex('Russian Twist', 'core', ['obliques']),
  ex('Dead Bug', 'core', ['core']),
  ex('Burpees', 'full_body', ['full body']),
  ex('Kettlebell Swing', 'full_body', ['glutes', 'hamstrings', 'core']),
  ex('Rowing Machine', 'cardio', ['cardio']),
]
const byId = new Map(library.map(item => [item.id, item]))
const ctx: WeekBuildContext = { exercises: library, existingByDay: {} }
const SEEDS = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 }

describe('split presets', () => {
  it('defaults to the five-day split with the weekend off but available', () => {
    expect(DEFAULT_SPLIT.Monday).toEqual({ enabled: true, focuses: ['chest', 'upper_body'], count: 5 })
    expect(DEFAULT_SPLIT.Tuesday.focuses).toEqual(['lower_body'])
    expect(DEFAULT_SPLIT.Wednesday.focuses).toEqual(['biceps', 'pull'])
    expect(DEFAULT_SPLIT.Thursday.focuses).toEqual(['shoulders', 'push'])
    expect(DEFAULT_SPLIT.Friday.focuses).toEqual(['full_body', 'core'])
    expect(DEFAULT_SPLIT.Saturday).toEqual({ enabled: false, focuses: ['cardio'], count: 4 })
    expect(DEFAULT_SPLIT.Sunday).toEqual({ enabled: false, focuses: ['core'], count: 4 })
  })

  it('recognises a preset regardless of counts, and a custom split', () => {
    expect(matchingPreset(DEFAULT_SPLIT)?.id).toBe('five-day')
    const ppl = splitFromPreset(SPLIT_PRESETS[1], 3)
    expect(matchingPreset(ppl)?.id).toBe('ppl')
    expect(matchingPreset({ ...ppl, Monday: { ...ppl.Monday, focuses: ['chest'] } })).toBeNull()
  })

  it('round-trips through storage and rejects bad data', () => {
    expect(parseSplit(serializeSplit(DEFAULT_SPLIT))).toEqual(DEFAULT_SPLIT)
    expect(parseSplit(null)).toBeNull()
    expect(parseSplit('nope')).toBeNull()
    expect(parseSplit(JSON.stringify({ v: 2, days: DEFAULT_SPLIT }))).toBeNull()
    const broken = JSON.parse(serializeSplit(DEFAULT_SPLIT))
    broken.days.Monday.focuses = ['not-a-focus']
    expect(parseSplit(JSON.stringify(broken))).toBeNull()
    broken.days.Monday.focuses = ['chest', 'chest', 'push', 'pull']
    broken.days.Monday.count = 99
    expect(parseSplit(JSON.stringify(broken))?.Monday).toEqual({ enabled: true, focuses: ['chest', 'push'], count: 12 })
  })
})

describe('day picks', () => {
  it('shares the count between two focuses', () => {
    expect(focusShares(5, 2)).toEqual([3, 2])
    expect(focusShares(4, 2)).toEqual([2, 2])
    expect(focusShares(4, 1)).toEqual([4])
  })

  it('builds each focus with no repeats in a day', () => {
    const picks = buildDayPicks(ctx, 'Wednesday', DEFAULT_SPLIT.Wednesday, 9, new Map())
    expect(picks).toHaveLength(5)
    expect(picks.filter(pick => pick.focus === 'biceps')).toHaveLength(3)
    expect(picks.filter(pick => pick.focus === 'pull')).toHaveLength(2)
    expect(new Set(picks.map(pick => pick.exerciseId)).size).toBe(5)
  })

  it('tops up from the other focus when one runs out', () => {
    const picks = buildDayPicks(ctx, 'Saturday', { enabled: true, focuses: ['cardio', 'core'], count: 6 }, 1, new Map())
    expect(picks.filter(pick => pick.focus === 'cardio').length).toBeLessThanOrEqual(2)
    expect(picks.length).toBeGreaterThan(3)
  })

  it('skips days that are off and exercises already planned', () => {
    expect(buildDayPicks(ctx, 'Saturday', DEFAULT_SPLIT.Saturday, 1, new Map())).toEqual([])
    const planned: WeekBuildContext = { exercises: library, existingByDay: { Tuesday: [16, 17] } }
    const picks = buildDayPicks(planned, 'Tuesday', DEFAULT_SPLIT.Tuesday, 1, new Map())
    expect(picks.map(pick => pick.exerciseId)).not.toContain(16)
    expect(picks.map(pick => pick.exerciseId)).not.toContain(17)
  })
})

describe('week picks', () => {
  it('builds each training day with its own focus, the same way for the same seeds', () => {
    const week = buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)
    expect(week.Monday.every(pick => pick.focus === 'chest' || pick.focus === 'upper_body')).toBe(true)
    expect(week.Tuesday.every(pick => byId.get(pick.exerciseId)?.exercise_type === 'lower_body' || pick.focus === 'lower_body')).toBe(true)
    expect(week.Saturday).toEqual([])
    expect(buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)).toEqual(week)
  })

  it('avoids repeating an exercise across the week while the library allows', () => {
    const week = buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)
    const all = Object.values(week).flat().map(pick => pick.exerciseId)
    expect(new Set(all).size).toBe(all.length)
  })

  it('reshuffles one day without touching the others', () => {
    const week = buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)
    const seen = new Set<string>()
    for (let seed = 100; seed < 120; seed++) {
      const next = rebuildDay(ctx, DEFAULT_SPLIT, week, 'Monday', seed)
      expect(next.Tuesday).toBe(week.Tuesday)
      expect(next.Friday).toBe(week.Friday)
      seen.add(next.Monday.map(pick => pick.exerciseId).join(','))
    }
    expect(seen.size).toBeGreaterThan(1)
  })

  it('lists what will be added, without anything already planned', () => {
    const planned: WeekBuildContext = { exercises: library, existingByDay: { Monday: [1] } }
    const picks = { ...emptyPicks(), Monday: [{ exerciseId: 1, focus: 'chest' as const }, { exerciseId: 2, focus: 'chest' as const }] }
    expect(picksToAdd(planned, picks)).toEqual([{ weekday: 'Monday', exerciseIds: [2] }])
  })
})

describe('swapping', () => {
  it('replaces one exercise with another for the same focus and leaves the rest', () => {
    const week = buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)
    const before = week.Wednesday.map(pick => pick.exerciseId)
    const after = swapPick(ctx, DEFAULT_SPLIT, week, 'Wednesday', 0, 7)!
    const ids = after.Wednesday.map(pick => pick.exerciseId)
    expect(ids[0]).not.toBe(before[0])
    expect(ids.slice(1)).toEqual(before.slice(1))
    expect(after.Wednesday[0].focus).toBe(week.Wednesday[0].focus)
    expect(new Set(ids).size).toBe(ids.length)
    expect(after.Monday).toBe(week.Monday)
  })

  it('walks through new options and returns null when there are none', () => {
    const tiny: WeekBuildContext = { exercises: library.filter(item => item.impact_areas[0] === 'calves'), existingByDay: {} }
    const split = { ...DEFAULT_SPLIT, Tuesday: { enabled: true, focuses: ['lower_body' as const], count: 1 } }
    const week = buildWeekPicks(tiny, split, SEEDS)
    expect(swapPick(tiny, split, week, 'Tuesday', 0, 1)).toBeNull()
  })

  it('swaps two days’ plans', () => {
    const week = buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS)
    const swapped = swapDays(DEFAULT_SPLIT, week, 'Tuesday', 'Saturday')
    expect(swapped.split.Saturday).toEqual(DEFAULT_SPLIT.Tuesday)
    expect(swapped.split.Tuesday.enabled).toBe(false)
    expect(swapped.picks.Saturday).toBe(week.Tuesday)
  })
})

describe('muscle overlap', () => {
  const find = (name: string) => library.find(item => item.name === name)!

  it('scores primary movers 1 and others 0.5', () => {
    const load = groupLoad([find('Bench Press'), find('Overhead Press')])
    expect(load.get('Chest')).toBe(1)
    expect(load.get('Triceps')).toBe(1)
    expect(load.get('Shoulders')).toBe(1)
    expect(workedGroups([find('Bench Press'), find('Tricep Pushdown')])).toEqual(['Triceps'])
  })

  it('warns when back-to-back days work the same group', () => {
    const picks = {
      ...emptyPicks(),
      Wednesday: [{ exerciseId: find('Dips').id, focus: 'push' as const }, { exerciseId: find('Tricep Pushdown').id, focus: 'push' as const }],
      // Bench, overhead press and push-ups each work triceps as a secondary muscle: 1.5 in total.
      Thursday: ['Bench Press', 'Overhead Press', 'Push-up'].map(name => ({ exerciseId: find(name).id, focus: 'push' as const })),
    }
    expect(overlapWarnings(ctx, picks)).toEqual([{ first: 'Wednesday', second: 'Thursday', groups: ['Triceps'] }])
  })

  it('does not warn for the five-day split’s upper days that are not next to each other', () => {
    const warnings = overlapWarnings(ctx, buildWeekPicks(ctx, DEFAULT_SPLIT, SEEDS))
    expect(warnings.every(w => !(w.first === 'Monday' && w.second === 'Tuesday' && w.groups.includes('Chest')))).toBe(true)
  })
})

describe('running-aware', () => {
  const WEEK = '2026-12-28'
  function planWith(runs: Partial<Record<number, SessionType>>): MarathonPlanDefinition {
    const days = Array.from({ length: 14 }, (_, i) => {
      const [y, m, d] = WEEK.split('-').map(Number)
      const dt = new Date(y, m - 1, d + i)
      const date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const type: SessionType = runs[i] ?? 'rest'
      return { date, weekNum: Math.floor(i / 7) + 1, dayIndex: i % 7, session: { type, title: `${type} run`, description: '' } }
    })
    return {
      id: 'p', name: 'Test', description: '', startDate: WEEK, raceDate: days[13].date,
      weeks: [0, 1].map(w => ({ weekNum: w + 1, startDate: days[w * 7].date, phase: 'Base', phaseNum: 1, weeklyKm: 0, focus: '', days: days.slice(w * 7, w * 7 + 7) })),
    }
  }
  const find = (name: string) => library.find(item => item.name === name)!
  const legs = () => [find('Squat'), find('Lunge'), find('Deadlift')].map(item => ({ exerciseId: item.id, focus: 'lower_body' as const }))

  it('flags heavy legs the day before a long run and suggests a day to swap with', () => {
    // Wednesday intervals is index 2; long run Sunday index 6. Legs on Tuesday clash with Wednesday intervals.
    const plan = planWith({ 1: 'easy', 2: 'intervals', 4: 'easy', 6: 'long' })
    const picks = { ...emptyPicks(), Tuesday: legs() }
    const [conflict] = runConflicts(ctx, picks, plan, WEEK)
    expect(conflict).toMatchObject({ day: 'Tuesday', when: 'next day' })
    expect(conflict.run.type).toBe('intervals')
    // Monday is next to the Tuesday easy run, so it clears the clash and is nearest.
    expect(conflict.swapWith).toBe('Monday')
  })

  it('flags heavy legs on the same day as a hard session', () => {
    const conflicts = runConflicts(ctx, { ...emptyPicks(), Wednesday: legs() }, planWith({ 2: 'tempo' }), WEEK)
    expect(conflicts[0]).toMatchObject({ day: 'Wednesday', when: 'same day' })
  })

  it('looks at next Monday for a Sunday leg day', () => {
    const conflicts = runConflicts(ctx, { ...emptyPicks(), Sunday: legs() }, planWith({ 7: 'long' }), WEEK)
    expect(conflicts[0]).toMatchObject({ day: 'Sunday', when: 'next day' })
  })

  it('ignores easy runs, light leg work and having no plan', () => {
    expect(runConflicts(ctx, { ...emptyPicks(), Tuesday: legs() }, planWith({ 2: 'easy' }), WEEK)).toEqual([])
    const light = { ...emptyPicks(), Tuesday: [{ exerciseId: find('Calf Raise').id, focus: 'lower_body' as const }] }
    expect(runConflicts(ctx, light, planWith({ 2: 'intervals' }), WEEK)).toEqual([])
    expect(runConflicts(ctx, { ...emptyPicks(), Tuesday: legs() }, null, WEEK)).toEqual([])
  })
})

