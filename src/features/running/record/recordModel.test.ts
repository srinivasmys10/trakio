import { afterEach, describe, expect, it, vi } from 'vitest'
import { positionToFix, recordingBlocker, newRecordingId } from './browserDeps'
import { gpsChip, recordingProblem, recoveredWhen, wakeLockNote } from './recordModel'

afterEach(() => { vi.unstubAllGlobals() })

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
