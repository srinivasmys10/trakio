import { describe, expect, it } from 'vitest'
import type { RunEntry } from './history'
import {
  axisLabels, formatDuration, formatKm, formatPaceShort, niceKmMax, paceRange, parseStatsActivity, parseStatsRange,
  percentChange, rangeLabel, runningStats, statsActivityLabel, weekDetail,
} from './stats'

const TODAY = '2026-12-24' // Thursday; week starts Mon 21 Dec

function run(date: string, km: number | null, minutes: number | null = null, title = 'Run', activityType: RunEntry['activityType'] = 'run'): RunEntry {
  return {
    key: `f:${date}:${km}:${minutes}`, date, title, activityType,
    distanceM: km === null ? null : Math.round(km * 1000),
    durationS: minutes === null ? null : Math.round(minutes * 60),
    notes: null, freeRun: null,
  }
}

describe('runningStats', () => {
  const history = [
    run('2026-12-23', 10, 50),          // this week, 5:00/km
    run('2026-12-21', 5, 30),           // this week, 6:00/km
    run('2026-12-17', 8, 44),           // last week, 5:30/km
    run('2026-12-09', 21.1, 120),       // 2 weeks ago (longest)
    run('2026-12-02', 0.4, 1.5),        // 3 weeks ago, too short for best pace
    run('2026-11-20', null, 40),        // 5 weeks ago, time only
    run('2026-12-26', 30, 150),         // future, ignored
  ]
  const stats = runningStats(history, TODAY)

  it('buckets the last 12 weeks by Monday, oldest first', () => {
    expect(stats.weeks).toHaveLength(12)
    expect(stats.weeks[11].weekStart).toBe('2026-12-21')
    expect(stats.weeks[0].weekStart).toBe('2026-10-05')
    expect(stats.thisWeek).toMatchObject({ runs: 2, distanceM: 15000, durationS: 4800 })
    expect(stats.lastWeek).toMatchObject({ weekStart: '2026-12-14', runs: 1, distanceM: 8000 })
    expect(stats.weekChangeM).toBe(7000)
  })

  it('averages pace over runs that have both distance and time', () => {
    expect(stats.thisWeek.paceSPerKm).toBe(320) // 80 min / 15 km
    expect(stats.weeks[6]).toMatchObject({ weekStart: '2026-11-16', runs: 1, paceSPerKm: null }) // time only
  })

  it('totals everything up to today', () => {
    expect(stats.totals.runs).toBe(6)
    expect(stats.totals.distanceM).toBe(44500)
    // 50 + 30 + 44 + 120 + 1.5 min over 44.5 km; the time-only run is left out of pace.
    expect(stats.totals.paceSPerKm).toBe(Math.round((245.5 * 60) / 44.5))
  })

  it('finds bests and ignores very short runs for pace', () => {
    expect(stats.longest).toMatchObject({ date: '2026-12-09', distanceM: 21100 })
    expect(stats.fastest).toMatchObject({ date: '2026-12-23', paceSPerKm: 300 })
    expect(stats.biggestWeek).toMatchObject({ weekStart: '2026-12-07', distanceM: 21100 })
  })

  it('averages the four completed weeks before this one', () => {
    // 14 Dec 8 km, 7 Dec 21.1 km, 30 Nov 0.4 km, 23 Nov 0 km
    expect(stats.fourWeekAvgM).toBe(Math.round(29500 / 4))
  })

  it('counts week streaks back from this week', () => {
    expect(stats.weekStreak).toBe(4) // 21 Dec, 14 Dec, 7 Dec, 30 Nov; 23 Nov is empty
  })

  it('does not break the streak for a week with no run yet', () => {
    const onlyPast = runningStats([run('2026-12-17', 5), run('2026-12-10', 5)], TODAY)
    expect(onlyPast.thisWeek.runs).toBe(0)
    expect(onlyPast.weekStreak).toBe(2)
    expect(runningStats([run('2026-12-03', 5)], TODAY).weekStreak).toBe(0)
  })

  it('handles no history', () => {
    const empty = runningStats([], TODAY)
    expect(empty.totals.runs).toBe(0)
    expect(empty.longest).toBeNull()
    expect(empty.fastest).toBeNull()
    expect(empty.biggestWeek).toBeNull()
    expect(empty.weeks.every(week => week.runs === 0)).toBe(true)
  })

  it('counts walks in totals, streaks and longest, but not fastest pace', () => {
    const history = [
      run('2026-12-23', 5, 30, 'Run'),
      run('2026-12-24', 12, 60, 'Walk', 'walk'), // longer and faster than the run
      run('2026-12-17', 4, 24, 'Walk', 'walk'),
    ]
    const s = runningStats(history, TODAY)
    expect(s.thisWeek).toMatchObject({ runs: 2, distanceM: 17000 })
    expect(s.totals).toMatchObject({ runs: 3, distanceM: 21000 })
    expect(s.longest).toMatchObject({ date: '2026-12-24', distanceM: 12000, title: 'Walk' })
    expect(s.fastest).toMatchObject({ date: '2026-12-23', paceSPerKm: 360, title: 'Run' })
    expect(s.weekStreak).toBe(2)
    expect(runningStats([run('2026-12-24', 3, 40, 'Walk', 'walk')], TODAY).fastest).toBeNull()
  })
})

describe('formatting', () => {
  it('formats distance, duration and pace', () => {
    expect(formatKm(21100)).toBe('21.1 km')
    expect(formatKm(5000)).toBe('5 km')
    expect(formatDuration(45 * 60)).toBe('45 min')
    expect(formatDuration(185 * 60)).toBe('3 h 05 min')
    expect(formatPaceShort(323)).toBe('5:23/km')
    expect(formatPaceShort(null)).toBe('—')
  })
})

describe('chart scales', () => {
  it('rounds the distance axis up to a friendly number', () => {
    expect(niceKmMax([{ distanceM: 0 }])).toBe(10)
    expect(niceKmMax([{ distanceM: 7300 }])).toBe(10)
    expect(niceKmMax([{ distanceM: 21100 }])).toBe(25)
    expect(niceKmMax([{ distanceM: 42000 }])).toBe(50)
    expect(niceKmMax([{ distanceM: 1500 }])).toBe(2)
  })

  it('pads the pace axis to 15-second steps', () => {
    expect(paceRange([{ paceSPerKm: null }])).toBeNull()
    expect(paceRange([{ paceSPerKm: 300 }, { paceSPerKm: 330 }])).toEqual({ fast: 285, slow: 345 })
    expect(paceRange([{ paceSPerKm: 300 }])).toEqual({ fast: 285, slow: 315 })
  })
})

describe('chart ranges', () => {
  const history = [
    run('2026-12-23', 10, 50),   // this week
    run('2026-12-03', 6, 33),    // 3 weeks ago (in 4-week range)
    run('2026-11-12', 12, 66),   // 6 weeks ago (in the 4 weeks before)
    run('2026-06-10', 20, 110),  // ~28 weeks ago (only in the 1-year range)
    run('2025-11-05', 8, 40),    // ~59 weeks ago (in the year before)
  ]

  it('builds as many weeks as the range', () => {
    expect(runningStats(history, TODAY, 4).weeks).toHaveLength(4)
    expect(runningStats(history, TODAY, 52).weeks).toHaveLength(52)
    expect(runningStats(history, TODAY, 52).weeks[0].weekStart).toBe('2025-12-29')
  })

  it('totals the range and the same span before it', () => {
    const four = runningStats(history, TODAY, 4)
    expect(four.range).toMatchObject({ runs: 2, distanceM: 16000, activeWeeks: 2 })
    expect(four.previousRange).toMatchObject({ runs: 1, distanceM: 12000, activeWeeks: 1 })
    expect(four.range.paceSPerKm).toBe(Math.round((83 * 60) / 16))

    const year = runningStats(history, TODAY, 52)
    expect(year.range).toMatchObject({ runs: 4, distanceM: 48000 })
    expect(year.previousRange).toMatchObject({ runs: 1, distanceM: 8000 })
  })

  it('keeps all-time stats the same whatever the range', () => {
    const four = runningStats(history, TODAY, 4)
    const year = runningStats(history, TODAY, 52)
    expect(four.totals).toEqual(year.totals)
    expect(four.longest).toEqual(year.longest)
  })

  it('parses stored values and labels ranges', () => {
    expect(parseStatsRange('4')).toBe(4)
    expect(parseStatsRange(52)).toBe(52)
    expect(parseStatsRange('7')).toBe(12)
    expect(parseStatsRange(null)).toBe(12)
    expect(parseStatsRange('12abc')).toBe(12)
    expect(rangeLabel(4)).toBe('4 weeks')
    expect(rangeLabel(52)).toBe('1 year')
  })

  it('computes percentage change only when there is a previous value', () => {
    expect(percentChange(16000, 12000)).toBe(33)
    expect(percentChange(6000, 12000)).toBe(-50)
    expect(percentChange(5000, 0)).toBeNull()
  })
})

describe('axisLabels', () => {
  const weeksEnding = (n: number) => runningStats([], TODAY, n).weeks.map(week => week.weekStart)

  it('labels every week for 4 weeks', () => {
    expect(axisLabels(weeksEnding(4))).toEqual(['30 Nov', '7 Dec', '14 Dec', 'This wk'])
  })

  it('labels every third week for 12 weeks', () => {
    const labels = axisLabels(weeksEnding(12))
    expect(labels[11]).toBe('This wk')
    expect(labels.filter(Boolean)).toEqual(['19 Oct', '9 Nov', '30 Nov', 'This wk'])
  })

  it('labels every other month for a year and keeps clear of "This wk"', () => {
    const labels = axisLabels(weeksEnding(52))
    expect(labels).toHaveLength(52)
    expect(labels[51]).toBe('This wk')
    expect(labels.slice(47, 51).every(label => label === '')).toBe(true)
    expect(labels.filter(Boolean)).toEqual(['Feb', 'Apr', 'Jun', 'Aug', 'Oct', 'This wk'])
  })
})

describe('activity filter', () => {
  const history = [
    run('2026-12-23', 5, 25, 'Run', 'run'),
    run('2026-12-24', 3, 40, 'Walk', 'walk'),
    run('2026-12-17', 4, 44, 'Walk', 'walk'),
  ]

  it('filters weekly totals, bests and streaks to runs or walks', () => {
    const runs = runningStats(history, TODAY, 12, 'run')
    expect(runs.thisWeek).toMatchObject({
      runs: 1, distanceM: 5000, runRuns: 1, walkRuns: 0, runDistanceM: 5000, walkDistanceM: 0,
    })
    expect(runs.totals).toMatchObject({ runs: 1, distanceM: 5000 })
    expect(runs.weekStreak).toBe(1)

    const walks = runningStats(history, TODAY, 12, 'walk')
    expect(walks.thisWeek).toMatchObject({
      runs: 1, distanceM: 3000, runRuns: 0, walkRuns: 1, runDistanceM: 0, walkDistanceM: 3000,
    })
    expect(walks.thisWeek.paceSPerKm).toBe(800)
    expect(walks.totals).toMatchObject({ runs: 2, distanceM: 7000 })
    expect(walks.longest).toMatchObject({ date: '2026-12-17', distanceM: 4000 })
    expect(walks.fastest).toBeNull()
    expect(walks.weekStreak).toBe(2)
  })

  it('splits run and walk distance in the unfiltered weekly stats', () => {
    const all = runningStats(history, TODAY, 12, 'all')
    expect(all.thisWeek).toMatchObject({
      runs: 2, distanceM: 8000, runRuns: 1, walkRuns: 1, runDistanceM: 5000, walkDistanceM: 3000,
    })
    expect(all.thisWeek.paceSPerKm).toBe(Math.round((65 * 60) / 8))
  })

  it('parses stored activity filters and labels counts', () => {
    expect(parseStatsActivity('walk')).toBe('walk')
    expect(parseStatsActivity('run')).toBe('run')
    expect(parseStatsActivity('bike')).toBe('all')
    expect(parseStatsActivity(null)).toBe('all')
    expect(statsActivityLabel('all', 1)).toBe('activity')
    expect(statsActivityLabel('all', 2)).toBe('activities')
    expect(statsActivityLabel('run', 1)).toBe('run')
    expect(statsActivityLabel('run', 0)).toBe('runs')
    expect(statsActivityLabel('walk', 2)).toBe('walks')
  })
})

describe('weekDetail', () => {
  const history = [
    { ...run('2026-12-24', 4, 40, 'Evening Walk', 'walk'), notes: 'Easy loop' },
    { ...run('2026-12-23', 10, 50, 'Tempo Run', 'run'), activityId: 'activity-23' },
    run('2026-12-21', 5, 30, 'Easy Run', 'run'),
    run('2026-12-17', 8, 44, 'Last week run', 'run'),
    run('2026-10-01', 100, 500, 'Way back', 'run'),
  ]

  it('summarises one week with totals, breakdown, comparison and entries', () => {
    const detail = weekDetail(history, TODAY, '2026-12-21', 4, 'all')
    expect(detail).toMatchObject({
      weekStart: '2026-12-21',
      weekEnd: '2026-12-27',
      isCurrentWeek: true,
      activeDays: 3,
      previousWeekM: 8000,
      weekChangeM: 11000,
      rangeAvgM: Math.round(27000 / 4),
    })
    expect(detail.totals).toEqual({
      activities: 3,
      distanceM: 19000,
      durationS: 120 * 60,
      paceSPerKm: Math.round((120 * 60) / 19),
    })
    expect(detail.byActivity.run).toEqual({
      activities: 2,
      distanceM: 15000,
      durationS: 80 * 60,
      paceSPerKm: 320,
    })
    expect(detail.byActivity.walk).toEqual({
      activities: 1,
      distanceM: 4000,
      durationS: 40 * 60,
      paceSPerKm: 600,
    })
    expect(detail.entries.map(entry => [entry.date, entry.title, entry.activityType])).toEqual([
      ['2026-12-24', 'Evening Walk', 'walk'],
      ['2026-12-23', 'Tempo Run', 'run'],
      ['2026-12-21', 'Easy Run', 'run'],
    ])
    expect(detail.entries[0]).toMatchObject({ notes: 'Easy loop', detailPath: null, paceSPerKm: 600 })
    expect(detail.entries[1]).toMatchObject({ detailPath: '/runs/activity-23', paceSPerKm: 300 })
    expect(detail.longest).toMatchObject({ title: 'Tempo Run', distanceM: 10000 })
  })

  it('applies the activity filter to the week detail', () => {
    const walks = weekDetail(history, TODAY, '2026-12-21', 4, 'walk')
    expect(walks.entries.map(entry => entry.title)).toEqual(['Evening Walk'])
    expect(walks.totals).toMatchObject({ activities: 1, distanceM: 4000 })
    expect(walks.byActivity.run.activities).toBe(0)
    expect(walks.byActivity.walk.activities).toBe(1)
    expect(walks.previousWeekM).toBe(0)
    expect(walks.longest).toMatchObject({ title: 'Evening Walk' })
  })

  it('handles an empty week and older weeks without changing the range average', () => {
    const empty = weekDetail(history, TODAY, '2026-12-07', 4, 'all')
    expect(empty.entries).toEqual([])
    expect(empty.totals).toEqual({ activities: 0, distanceM: 0, durationS: 0, paceSPerKm: null })
    expect(empty.activeDays).toBe(0)
    expect(empty.longest).toBeNull()
    expect(empty.isCurrentWeek).toBe(false)
    expect(empty.rangeAvgM).toBe(Math.round(27000 / 4))
    expect(empty.previousWeekM).toBe(0)
  })
})
