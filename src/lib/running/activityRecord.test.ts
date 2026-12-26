import { describe, expect, it } from 'vitest'
import {
  buildRunActivity, defaultRunTitle, freeRunSummary, fromActivityRow, localDateIn, normaliseDetails, resolveTimezone,
  toActivityRow, toSplitRows, validateDetails, validateRunActivity,
} from './activityRecord'
import type { RunActivity } from './activityRecord'
import { processTrack } from './trackProcessing'
import { syntheticRun } from './__fixtures__/syntheticTraces'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
// 19:30 UTC on 26 Dec is 06:30 on 27 Dec in Sydney (AEDT, UTC+11).
const START = Date.UTC(2026, 11, 26, 19, 30, 0)

function activity(overrides: Partial<RunActivity> = {}): RunActivity {
  const { trace } = syntheticRun({ seed: 3, distanceKm: 2.3, heartRateBpm: 150, climbM: 8, altitudeNoiseM: 1 })
  return {
    ...buildRunActivity({
      id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed: processTrack(trace),
      source: 'phone', recordingPlatform: 'android', nowMs: START + 3_600_000,
    }),
    ...overrides,
  }
}

describe('time zones and titles', () => {
  it('derives the local date and title in the run’s timezone', () => {
    expect(localDateIn(START, 'Australia/Sydney')).toBe('2026-12-27')
    expect(localDateIn(START, 'America/New_York')).toBe('2026-12-26')
    expect(defaultRunTitle(START, 'Australia/Sydney')).toBe('Morning Run')
    expect(defaultRunTitle(START, 'Europe/London')).toBe('Evening Run')
    expect(defaultRunTitle(Date.UTC(2026, 11, 26, 1, 0), 'Australia/Sydney')).toBe('Lunch Run')
    expect(defaultRunTitle(Date.UTC(2026, 11, 26, 4, 0), 'Australia/Sydney')).toBe('Afternoon Run')
    expect(defaultRunTitle(Date.UTC(2026, 11, 26, 13, 0), 'Australia/Sydney')).toBe('Night Run')
  })

  it('falls back to UTC for unknown zones', () => {
    expect(resolveTimezone('Mars/Olympus')).toBe('UTC')
    expect(resolveTimezone('')).toBe('UTC')
    expect(resolveTimezone('Australia/Sydney')).toBe('Australia/Sydney')
  })
})

describe('buildRunActivity', () => {
  it('rounds measured values once and keeps the engine’s splits', () => {
    const a = activity()
    expect(a).toMatchObject({
      id: ID, title: 'Morning Run', timezone: 'Australia/Sydney', localDate: '2026-12-27',
      startedAt: '2026-12-26T19:30:00.000Z', source: 'phone', recordingPlatform: 'android', hasRoute: true, engineVersion: 1,
      clientUpdatedAt: '2026-12-26T20:30:00.000Z', notes: null, rpe: null,
    })
    expect(Number.isInteger(a.distanceM)).toBe(true)
    expect(Number.isInteger(a.elapsedS)).toBe(true)
    expect(a.movingS).toBeLessThanOrEqual(a.elapsedS)
    expect(a.distanceM).toBeGreaterThan(2250)
    expect(a.splits.filter(s => !s.isPartial)).toHaveLength(2)
    expect(a.splits[2].isPartial).toBe(true)
    expect(a.avgHeartRateBpm ?? 0).toBeCloseTo(150, 0)
    expect(a.gpsQuality?.acceptedFixes).toBeGreaterThan(500)
    expect(a.routeBounds?.minLat).toBeLessThan(a.routeBounds?.maxLat ?? 0)
    expect(validateRunActivity(a)).toBeNull()
  })

  it('uses elapsed time as moving time for imports without pause data', () => {
    const { trace } = syntheticRun({ seed: 3, distanceKm: 1, stops: [{ fromS: 100, toS: 200 }] })
    const a = buildRunActivity({
      id: ID, startedAtMs: START, timezone: 'UTC', processed: processTrack(trace), source: 'file_import', movingTimeEstimated: true,
    })
    expect(a.movingS).toBe(a.elapsedS)
    expect(a.movingTimeEstimated).toBe(true)
  })

  it('defaults old payloads to a run and titles empty walks as Walk', () => {
    const { trace } = syntheticRun({ seed: 3, distanceKm: 1.5 })
    const old = buildRunActivity({
      id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed: processTrack(trace), source: 'phone',
    })
    expect(old.activityType).toBe('run')
    const walk = buildRunActivity({
      id: ID, activityType: 'walk', title: '   ', startedAtMs: START, timezone: 'Australia/Sydney',
      processed: processTrack(trace), source: 'phone',
    })
    expect(walk).toMatchObject({ activityType: 'walk', title: 'Walk' })
  })
})

describe('validation', () => {
  it('accepts a normal run and rejects what the database would refuse', () => {
    expect(validateRunActivity(activity())).toBeNull()
    expect(validateRunActivity(activity({ id: 'not-a-uuid' }))).toMatch(/invalid id/)
    expect(validateRunActivity(activity({ elapsedS: 0, movingS: 0 }))).toMatch(/nothing to save/)
    expect(validateRunActivity(activity({ distanceM: 200_001 }))).toMatch(/200 km/)
    expect(validateRunActivity(activity({ elapsedS: 90_000, movingS: 100 }))).toMatch(/24 hours/)
    expect(validateRunActivity(activity({ movingS: 999_999 }))).toMatch(/invalid times/)
    expect(validateRunActivity(activity({ notes: 'x'.repeat(501) }))).toMatch(/500/)
    expect(validateRunActivity(activity({ rpe: 11 }))).toMatch(/between 1 and 10/)
    expect(validateRunActivity(activity({ avgHeartRateBpm: 300 }))).toMatch(/heart rate/)
  })

  it('normalises details', () => {
    expect(normaliseDetails({ title: '  Long   run ', notes: '  ', rpe: 6.6 })).toEqual({ title: 'Long run', notes: null, rpe: 7 })
    expect(normaliseDetails({})).toEqual({ title: 'Run', notes: null, rpe: null })
    expect(validateDetails({ title: 'x'.repeat(81), notes: null, rpe: null })).toMatch(/80/)
    expect(validateDetails({ title: 'Run', notes: null, rpe: 0 })).toMatch(/between 1 and 10/)
  })
})

describe('free run mirror and rows', () => {
  it('mirrors date, distance, moving time and notes', () => {
    const a = activity({ notes: 'Tempo' })
    expect(freeRunSummary(a)).toEqual({ date: '2026-12-27', distanceM: a.distanceM, durationS: a.movingS, notes: 'Tempo', activityType: 'run' })
    expect(freeRunSummary(activity({ movingS: 0 })).durationS).toBe(activity().elapsedS)
  })

  it('keeps walks distinct in titles, summaries and rows', () => {
    const { trace } = syntheticRun({ seed: 3, distanceKm: 1.2 })
    const walk = buildRunActivity({
      id: ID, activityType: 'walk', startedAtMs: START, timezone: 'Australia/Sydney', processed: processTrack(trace),
      source: 'phone', recordingPlatform: 'web',
    })
    expect(walk.activityType).toBe('walk')
    expect(walk.title).toBe('Morning Walk')
    expect(freeRunSummary(walk).activityType).toBe('walk')
    const row = toActivityRow(walk)
    expect(row.activity_type).toBe('walk')
    expect(fromActivityRow(JSON.parse(JSON.stringify(row)), [])?.activityType).toBe('walk')
    expect(validateRunActivity({ ...walk, activityType: 'bike' as never })).toMatch(/invalid type/)
  })

  it('round-trips through database rows', () => {
    const a = activity({ notes: 'Tempo', rpe: 7 })
    const row = toActivityRow(a)
    const splits = toSplitRows(a.splits)
    expect(row).toMatchObject({ id: ID, local_date: '2026-12-27', started_at: '2026-12-26T19:30:00.000Z', distance_m: a.distanceM })
    expect(splits[0]).toMatchObject({ split_index: 1, start_ms: 0, is_partial: false })
    for (const s of splits) {
      expect(Number.isInteger(s.start_ms) && Number.isInteger(s.end_ms) && Number.isInteger(s.elapsed_ms) && Number.isInteger(s.moving_ms)).toBe(true)
      expect(s.moving_ms).toBeLessThanOrEqual(s.elapsed_ms)
    }
    // As PostgREST returns them: JSON round-trip, and timestamps with a +00:00 offset.
    const fromServer = JSON.parse(JSON.stringify({ ...row, started_at: '2026-12-26T19:30:00+00:00' }))
    const back = fromActivityRow(fromServer, JSON.parse(JSON.stringify([...splits].reverse())))
    expect(back).toEqual(a)
  })

  it('rejects unusable rows', () => {
    expect(fromActivityRow({ id: ID }, [])).toBeNull()
    expect(fromActivityRow({ ...toActivityRow(activity()), source: 'strava' }, [])).toBeNull()
  })
})
