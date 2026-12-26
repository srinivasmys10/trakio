import { afterEach, describe, expect, it, vi } from 'vitest'
import { positionToFix, recordingBlocker, newRecordingId } from './browserDeps'
import { setUnitsForTest } from '../../../lib/units'
import type { LiveTrackState } from '../../../lib/running/trackTypes'
import {
  distanceUnitLabel, distanceValue, formatLiveClock, formatShortClock, gpsChip,
  paceUnitLabel, paceValue, recordingProblem, recoveredWhen, splitBarModel,
  splitBarsSummary, wakeLockNote,
} from './recordModel'

afterEach(() => { vi.unstubAllGlobals(); setUnitsForTest('metric') })

function position(coords: Partial<GeolocationCoordinates>): GeolocationPosition {
  return {
    timestamp: 1798000000000,
    coords: { latitude: -33.87, longitude: 151.21, accuracy: 6, altitude: null, altitudeAccuracy: null, heading: null, speed: null, ...coords },
  } as GeolocationPosition
}

describe('positionToFix', () => {
  it('keeps what the browser reports and omits nulls', () => {
    expect(positionToFix(position({}))).toEqual({ lat: -33.87, lon: 151.21, wallMs: 1798000000000, accM: 6 })
    expect(positionToFix(position({ speed: 3.1, heading: 90, altitude: 42, altitudeAccuracy: 8 }))).toEqual({
      lat: -33.87, lon: 151.21, wallMs: 1798000000000, accM: 6, speedMps: 3.1, bearingDeg: 90, altEllipsoidM: 42, vAccM: 8,
    })
    expect(positionToFix(position({ speed: 0, heading: 90 })).bearingDeg).toBeUndefined()
  })
})

describe('recordingBlocker', () => {
  const env = (secure: boolean, coarse: boolean, geo = true) => {
    vi.stubGlobal('window', { isSecureContext: secure, matchMedia: () => ({ matches: coarse }) })
    vi.stubGlobal('navigator', geo ? { geolocation: {} } : {})
  }
  it('allows phones and blocks insecure pages, missing GPS and desktops', () => {
    env(true, true); expect(recordingBlocker(false)).toBeNull()
    env(false, true); expect(recordingBlocker(false)).toBe('insecure')
    env(true, true, false); expect(recordingBlocker(false)).toBe('unsupported')
    env(true, false); expect(recordingBlocker(false)).toBe('desktop')
    env(true, false); expect(recordingBlocker(true)).toBeNull()
  })
})

describe('recorder text', () => {
  it('describes GPS status', () => {
    expect(gpsChip('ready', 4.6)).toEqual({ tone: 'ready', text: 'GPS ready · ±5 m' })
    expect(gpsChip('weak', 38)).toEqual({ tone: 'weak', text: 'Weak GPS · ±38 m' })
    expect(gpsChip('searching', null).text).toBe('Searching for GPS…')
    expect(gpsChip('lost', 5).text).toBe('GPS signal lost')
  })

  it('explains what blocks recording, most fundamental first', () => {
    expect(recordingProblem('desktop', 'denied', true)?.title).toBe('Record on your phone')
    expect(recordingProblem(null, 'denied', true)?.title).toBe('Location is turned off for Trakio')
    expect(recordingProblem(null, null, true)?.title).toBe('Precise location is off')
    expect(recordingProblem(null, 'timeout', false)).toBeNull()
  })

  it('words the screen and recovery notes', () => {
    expect(wakeLockNote('held')).toMatch(/^Keep Trakio open/)
    expect(wakeLockNote('unsupported')).toMatch(/can’t do it for you/)
    expect(recoveredWhen(0, 30_000)).toBe('just now')
    expect(recoveredWhen(0, 12 * 60_000)).toBe('12 min ago')
    expect(recoveredWhen(0, 135 * 60_000)).toBe('2 h 15 min ago')
  })

  it('makes v4 UUIDs', () => {
    expect(newRecordingId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('live recorder display helpers', () => {
  it('formats the start card and fixed-width live timer', () => {
    expect(formatShortClock(0)).toBe('00:00')
    expect(formatShortClock(4_000)).toBe('00:04')
    expect(formatShortClock(3_661_000)).toBe('1:01:01')
    expect(formatShortClock(Number.NaN)).toBe('00:00')
    expect(formatLiveClock(0)).toBe('00:00:00')
    expect(formatLiveClock(4_000)).toBe('00:00:04')
    expect(formatLiveClock(3_661_000)).toBe('01:01:01')
    expect(formatLiveClock(-5_000)).toBe('00:00:00')
  })

  it('formats pace and distance without units, in the current unit system', () => {
    expect(paceValue(null)).toBe('--:--')
    expect(paceValue(0)).toBe('--:--')
    expect(paceValue(303)).toBe('5:03')
    expect(distanceValue(1234)).toBe('1.23')
    expect(distanceValue(Number.NaN)).toBe('0.00')
    expect(paceUnitLabel()).toBe('/km')
    expect(distanceUnitLabel()).toBe('km')

    setUnitsForTest('imperial')
    expect(paceValue(303)).toBe('8:08')
    expect(distanceValue(1609.344)).toBe('1.00')
    expect(paceUnitLabel()).toBe('/mi')
    expect(distanceUnitLabel()).toBe('mi')
  })

  it('builds the split bar strip and its screen-reader summary', () => {
    const live = {
      completedSplits: [],
      currentSplit: null,
    } as unknown as LiveTrackState
    expect(splitBarModel(live)).toEqual([
      { key: 'current-1', index: 1, state: 'current', pace: '--:--' },
      { key: 'upcoming-2', index: 2, state: 'upcoming', pace: null },
      { key: 'upcoming-3', index: 3, state: 'upcoming', pace: null },
    ])
    expect(splitBarsSummary(live)).toBe('Kilometre 1 in progress.')

    const withSplits = {
      completedSplits: [{ index: 1, paceSPerKm: 300 }],
      currentSplit: { index: 2, paceSPerKm: 310 },
    } as unknown as LiveTrackState
    expect(splitBarModel(withSplits)).toEqual([
      { key: 'done-1', index: 1, state: 'done', pace: '5:00' },
      { key: 'current-2', index: 2, state: 'current', pace: '5:10' },
      { key: 'upcoming-3', index: 3, state: 'upcoming', pace: null },
    ])
    expect(splitBarsSummary(withSplits)).toBe('Kilometre 1: 5:00 per km. Kilometre 2 in progress.')

    setUnitsForTest('imperial')
    expect(splitBarsSummary(withSplits)).toBe('Mile 1: 8:03 per mi. Mile 2 in progress.')
  })
})
