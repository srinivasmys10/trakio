import { afterEach, describe, expect, it } from 'vitest'
import {
  CM_PER_INCH, KG_PER_LB, cmToIn, displayLength, displayWeight, inToCm, kgToLb,
  lbToKg, lengthUnit, setUnitsForTest, toCm, toKg, weightUnit,
} from './units'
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

describe('mass and length conversions', () => {
  it('converts kg and lb both ways', () => {
    expect(kgToLb(100)).toBeCloseTo(220.462262, 5)
    expect(lbToKg(220.462262)).toBeCloseTo(100, 5)
    expect(kgToLb(KG_PER_LB)).toBeCloseTo(1, 10)
    expect(lbToKg(KG_PER_LB)).toBeCloseTo(KG_PER_LB * KG_PER_LB, 10)
  })

  it('converts cm and inches both ways', () => {
    expect(cmToIn(2.54)).toBeCloseTo(1, 10)
    expect(inToCm(1)).toBeCloseTo(2.54, 10)
    expect(CM_PER_INCH).toBe(2.54)
  })

  it('uses the units preference for weight and length display', () => {
    setUnitsForTest('metric')
    expect(weightUnit()).toBe('kg')
    expect(lengthUnit()).toBe('cm')
    expect(displayWeight(80)).toBe(80)
    expect(toKg(80)).toBe(80)
    expect(displayLength(180)).toBe(180)
    expect(toCm(180)).toBe(180)

    setUnitsForTest('imperial')
    expect(weightUnit()).toBe('lb')
    expect(lengthUnit()).toBe('in')
    expect(displayWeight(100)).toBeCloseTo(220.462262, 5)
    expect(toKg(100)).toBeCloseTo(45.359237, 6)
    expect(displayLength(180)).toBeCloseTo(70.8661417, 5)
    expect(toCm(70)).toBeCloseTo(177.8, 6)
  })
})
