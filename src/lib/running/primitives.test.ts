import { describe, expect, it } from 'vitest'
import { trackConfig } from './accuracyConstants'
import { createAutoPauseDetector } from './autoPause'
import { createElevationTracker } from './elevation'
import { haversineM, isValidLatLon, offsetLatLon, quantile } from './geo'

describe('haversineM', () => {
  it('matches known distances', () => {
    expect(haversineM(51.5, -0.15, 51.5, -0.15)).toBe(0)
    // One degree of latitude ≈ 111.195 km on a 6371.0088 km sphere.
    expect(haversineM(0, 0, 1, 0)).toBeCloseTo(111_195, -1)
    // London (Charing Cross) to Paris (Notre-Dame) ≈ 343.9 km.
    expect(haversineM(51.5074, -0.1278, 48.8530, 2.3499) / 1000).toBeCloseTo(343.9, 0)
  })

  it('round-trips small offsets', () => {
    const [lat, lon] = offsetLatLon(51.5, -0.15, 300, 400)
    expect(haversineM(51.5, -0.15, lat, lon)).toBeCloseTo(500, 0)
  })
})

describe('isValidLatLon / quantile', () => {
  it('rejects out-of-range, non-finite and null-island coordinates', () => {
    expect(isValidLatLon(51.5, -0.15)).toBe(true)
    expect(isValidLatLon(91, 0)).toBe(false)
    expect(isValidLatLon(0, 181)).toBe(false)
    expect(isValidLatLon(Number.NaN, 0)).toBe(false)
    expect(isValidLatLon(0, 0)).toBe(false)
    expect(isValidLatLon('51', 0)).toBe(false)
  })

  it('interpolates quantiles', () => {
    expect(quantile([], 0.5)).toBeNull()
    expect(quantile([3, 1, 2], 0.5)).toBe(2)
    expect(quantile([0, 10], 0.9)).toBeCloseTo(9)
  })
})

describe('createAutoPauseDetector', () => {
  const cfg = trackConfig()
  const detector = () => createAutoPauseDetector({
    pauseSpeedMps: cfg.autoPauseSpeedMps,
    pauseAfterMs: cfg.autoPauseAfterMs,
    resumeSpeedMps: cfg.autoResumeSpeedMps,
    resumeFixes: cfg.autoResumeFixes,
  })

  it('pauses after 5 s below the threshold, back-dated to the slowdown, and resumes on movement', () => {
    const d = detector()
    for (let s = 0; s < 10; s++) d.push(s * 1000, 3)
    for (let s = 10; s < 40; s++) d.push(s * 1000, 0.1)
    expect(d.isPaused()).toBe(true)
    expect(d.intervals(40_000)).toEqual([{ startMs: 10_000, endMs: 40_000, kind: 'auto' }])
    d.push(40_000, 2.5)
    expect(d.isPaused()).toBe(true)
    d.push(41_000, 2.8)
    expect(d.isPaused()).toBe(false)
    expect(d.intervals()).toEqual([{ startMs: 10_000, endMs: 40_000, kind: 'auto' }])
  })

  it('ignores short slowdowns and a single fast sample', () => {
    const d = detector()
    for (let s = 0; s < 4; s++) d.push(s * 1000, 0.2)
    d.push(4000, 3)
    expect(d.isPaused()).toBe(false)
    for (let s = 5; s < 12; s++) d.push(s * 1000, 0.2)
    d.push(12_000, 3)
    d.push(13_000, 0.2)
    d.push(14_000, 3)
    expect(d.isPaused()).toBe(true)
  })

  it('closes an open auto-pause when interrupted', () => {
    const d = detector()
    for (let s = 0; s <= 10; s++) d.push(s * 1000, 0)
    d.interrupt(12_000)
    expect(d.isPaused()).toBe(false)
    expect(d.intervals()).toEqual([{ startMs: 0, endMs: 12_000, kind: 'auto' }])
  })
})

describe('createElevationTracker', () => {
  it('does not count noise as climbing', () => {
    const e = createElevationTracker(10, 3)
    let seed = 3
    for (let s = 0; s < 1800; s++) {
      seed = (seed * 16807) % 2147483647
      e.push(s * 1000, 30 + ((seed / 2147483647) - 0.5) * 6)
    }
    expect(e.gainM()).toBeLessThan(5)
  })

  it('measures a 40 m climb and descent', () => {
    const e = createElevationTracker(10, 3)
    for (let s = 0; s <= 400; s++) e.push(s * 1000, 30 + 40 * Math.sin((Math.PI * s) / 400))
    expect(e.gainM()).toBeGreaterThan(34)
    expect(e.gainM()).toBeLessThan(41)
    expect(e.lossM()).toBeGreaterThan(30)
    expect(e.valueAt(-5)).toBeCloseTo(30)
    expect(e.count()).toBe(401)
  })

  it('ignores non-finite and out-of-order samples', () => {
    const e = createElevationTracker(1, 1)
    e.push(1000, 10)
    e.push(500, 50)
    e.push(2000, Number.NaN)
    expect(e.count()).toBe(1)
    expect(e.valueAt(5000)).toBe(10)
  })
})
