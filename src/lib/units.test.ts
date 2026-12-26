import { afterEach, describe, expect, it } from 'vitest'
import { setUnitsForTest } from './units'
import { formatDistanceKm, formatMetres, formatPacePerKm, formatSignedMetres, formatSplitDistance } from '../features/running/detail/runDetailModel'

afterEach(() => setUnitsForTest('metric'))

describe('units', () => {
  it('formats metric by default', () => {
    expect(formatDistanceKm(5012)).toBe('5.01 km')
    expect(formatPacePerKm(330)).toBe('5:30 /km')
    expect(formatMetres(42)).toBe('42 m')
  })

  it('formats miles, pace per mile and feet', () => {
    setUnitsForTest('imperial')
    expect(formatDistanceKm(5012)).toBe('3.11 mi')
    expect(formatPacePerKm(300)).toBe('8:03 /mi')
    expect(formatMetres(100)).toBe('328 ft')
    expect(formatSignedMetres(-10)).toBe('−33 ft')
    expect(formatSplitDistance(1609.344, false)).toBe('1 mi')
    expect(formatSplitDistance(800, true)).toBe('0.50 mi')
  })
})
