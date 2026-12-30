import { describe, expect, it } from 'vitest'
import {
  BODY_METRICS, MAX_BODY_NOTE_LENGTH, bodyMetricDefinition, bodyMetricDisplayUnit,
  bodyValueFromDisplay, bodyValueToDisplay, formatBodyValue, isBodyMetric, isBodyMetricUnit,
  isBodySide, isValidIsoDate, metricCanonicalUnit, metricTrend, normalizeBodyNote,
  sortBodyMeasurements, validateBodyMeasurementInput, validateBodyValue,
} from './bodyMetrics'
import type { BodyMeasurement } from '../types'

function measurement(overrides: Partial<BodyMeasurement> = {}): BodyMeasurement {
  return {
    id: 'a',
    measured_on: '2026-12-01',
    metric: 'bodyweight',
    value: 72,
    secondary_value: null,
    unit: 'kg',
    side: null,
    note: null,
    created_at: '2026-12-01T08:00:00.000Z',
    ...overrides,
  }
}

describe('body metric definitions and conversion', () => {
  it('exposes the expanded metric set with canonical units', () => {
    expect(BODY_METRICS).toEqual([
      'bodyweight', 'neck', 'shoulders', 'chest', 'upper_arm', 'forearm', 'waist', 'hips',
      'thigh', 'calf', 'body_fat', 'blood_pressure', 'resting_pulse',
    ])
    expect(metricCanonicalUnit('bodyweight')).toBe('kg')
    expect(metricCanonicalUnit('waist')).toBe('cm')
    expect(metricCanonicalUnit('upper_arm')).toBe('cm')
    expect(metricCanonicalUnit('body_fat')).toBe('%')
    expect(metricCanonicalUnit('blood_pressure')).toBe('mmHg')
    expect(metricCanonicalUnit('resting_pulse')).toBe('bpm')
    expect(isBodyMetric('neck')).toBe(true)
    expect(isBodyMetric('blood_pressure')).toBe(true)
    expect(isBodyMetric('height')).toBe(false)
    expect(isBodyMetricUnit('lb')).toBe(false)
    expect(isBodyMetricUnit('mmHg')).toBe(true)
    expect(isBodySide('left')).toBe(true)
    expect(isBodySide('middle')).toBe(false)
  })

  it('converts kg and cm for imperial display and round-trips inputs', () => {
    expect(bodyValueToDisplay('bodyweight', 70, 'metric')).toBe(70)
    expect(bodyValueToDisplay('bodyweight', 70, 'imperial')).toBeCloseTo(154.3236, 3)
    expect(bodyValueFromDisplay('bodyweight', 154.3236, 'imperial')).toBeCloseTo(70, 3)
    expect(bodyValueToDisplay('waist', 80, 'imperial')).toBeCloseTo(31.496, 3)
    expect(bodyValueFromDisplay('waist', 31.496, 'imperial')).toBeCloseTo(80, 3)
    expect(bodyValueToDisplay('body_fat', 18, 'imperial')).toBe(18)
    expect(bodyValueFromDisplay('body_fat', 18, 'metric')).toBe(18)
    expect(bodyMetricDisplayUnit('bodyweight', 'imperial')).toBe('lb')
    expect(bodyMetricDisplayUnit('waist', 'imperial')).toBe('in')
    expect(bodyMetricDisplayUnit('body_fat', 'imperial')).toBe('%')
  })

  it('formats values with the display unit and trims trailing zeros', () => {
    expect(formatBodyValue('bodyweight', 72.5, 'metric')).toBe('72.5 kg')
    expect(formatBodyValue('bodyweight', 72, 'metric')).toBe('72 kg')
    expect(formatBodyValue('body_fat', 18.25, 'metric')).toBe('18.3%')
    expect(formatBodyValue('bodyweight', 70, 'imperial')).toBe('154.3 lb')
    expect(formatBodyValue('waist', 80, 'imperial')).toBe('31.5 in')
  })

  it('validates canonical ranges and full inputs', () => {
    expect(validateBodyValue('bodyweight', 20)).toBeNull()
    expect(validateBodyValue('bodyweight', 500)).toBeNull()
    expect(validateBodyValue('bodyweight', 19.9)).toMatch(/between 20 and 500 kg/)
    expect(validateBodyValue('waist', 300)).toBeNull()
    expect(validateBodyValue('waist', 4)).toMatch(/between 5 and 300 cm/)
    expect(validateBodyValue('body_fat', 75)).toBeNull()
    expect(validateBodyValue('body_fat', 0.5)).toMatch(/between 1 and 75 %/)
    expect(validateBodyValue('bodyweight', Number.NaN)).toBe('Enter a number.')
    expect(validateBodyValue('bodyweight', Number.POSITIVE_INFINITY)).toBe('Enter a number.')

    const valid = {
      metric: 'bodyweight' as const,
      measured_on: '2026-12-31',
      value: 72.5,
      unit: 'kg' as const,
    }
    expect(validateBodyMeasurementInput(valid)).toBeNull()
    expect(validateBodyMeasurementInput({ ...valid, unit: 'lb' as never })).toMatch(/Use kg/)
    expect(validateBodyMeasurementInput({ ...valid, metric: 'waist' as const })).toMatch(/Use cm/)
    expect(validateBodyMeasurementInput({ ...valid, measured_on: '2026-02-30' })).toMatch(/date/)
    expect(validateBodyMeasurementInput({ ...valid, measured_on: '1800-01-01' })).toMatch(/date/)
    expect(validateBodyMeasurementInput({ ...valid, value: 1000 })).toMatch(/between/)
    expect(validateBodyMeasurementInput({ ...valid, secondary_value: 0 })).toMatch(/Secondary/)
    expect(validateBodyMeasurementInput({ ...valid, secondary_value: 120 })).toBeNull()
    expect(validateBodyMeasurementInput({ ...valid, side: 'middle' as never })).toMatch(/side/)
    expect(validateBodyMeasurementInput({ ...valid, note: 'x'.repeat(MAX_BODY_NOTE_LENGTH + 1) }))
      .toMatch(/500/)

    const bp = {
      metric: 'blood_pressure' as const,
      measured_on: '2026-12-31',
      value: 120,
      secondary_value: 80,
      unit: 'mmHg' as const,
    }
    expect(validateBodyMeasurementInput(bp)).toBeNull()
    expect(formatBodyValue('blood_pressure', 120, 'metric', 1, 80)).toBe('120/80 mmHg')
    expect(validateBodyMeasurementInput({ ...bp, secondary_value: null })).toMatch(/diastolic/)
    expect(validateBodyMeasurementInput({ ...bp, secondary_value: 200 })).toMatch(/diastolic/)
    expect(validateBodyMeasurementInput({ ...bp, value: 59 })).toMatch(/between 60 and 260/)
    const side = { metric: 'upper_arm' as const, measured_on: '2026-12-31', value: 36, unit: 'cm' as const, side: 'left' as const }
    expect(validateBodyMeasurementInput(side)).toBeNull()
  })

  it('parses ISO dates strictly', () => {
    expect(isValidIsoDate('2026-12-31')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false)
    expect(isValidIsoDate('2024-02-29')).toBe(true)
    expect(isValidIsoDate('2026-1-1')).toBe(false)
    expect(isValidIsoDate('')).toBe(false)
  })

  it('normalizes notes safely', () => {
    expect(normalizeBodyNote('  Morning  ')).toBe('Morning')
    expect(normalizeBodyNote('   ')).toBeNull()
    expect(normalizeBodyNote(null)).toBeNull()
    expect(normalizeBodyNote('x'.repeat(MAX_BODY_NOTE_LENGTH + 5))).toHaveLength(MAX_BODY_NOTE_LENGTH)
  })
})

describe('body measurement history and trends', () => {
  it('sorts newest first and builds chronological trends', () => {
    const items = [
      measurement({ id: 'old', measured_on: '2026-12-01', value: 74 }),
      measurement({ id: 'new', measured_on: '2026-12-03', value: 72.5 }),
      measurement({ id: 'mid', measured_on: '2026-12-02', value: 73 }),
      measurement({ id: 'waist', measured_on: '2026-12-04', value: 82, metric: 'waist', unit: 'cm' }),
    ]
    expect(sortBodyMeasurements(items).map(item => item.id)).toEqual(['waist', 'new', 'mid', 'old'])
    const trend = metricTrend(items, 'bodyweight')
    expect(trend.latest?.id).toBe('new')
    expect(trend.previous?.id).toBe('mid')
    expect(trend.delta).toBeCloseTo(-0.5, 6)
    expect(trend.series.map(item => item.id)).toEqual(['old', 'mid', 'new'])
  })

  it('handles missing and single-entry trends', () => {
    expect(metricTrend([], 'chest')).toEqual({ latest: null, previous: null, delta: null, series: [] })
    const single = metricTrend([measurement({ id: 'only' })], 'bodyweight')
    expect(single.latest?.id).toBe('only')
    expect(single.previous).toBeNull()
    expect(single.delta).toBeNull()
    expect(single.series.map(item => item.id)).toEqual(['only'])
  })

  it('orders same-day entries by creation time', () => {
    const items = [
      measurement({ id: 'earlier', created_at: '2026-12-01T07:00:00.000Z' }),
      measurement({ id: 'later', created_at: '2026-12-01T09:00:00.000Z' }),
    ]
    expect(sortBodyMeasurements(items).map(item => item.id)).toEqual(['later', 'earlier'])
  })

  it('falls back to the first definition only for unknown metrics', () => {
    expect(bodyMetricDefinition('body_fat').label).toBe('Body fat')
  })
})
