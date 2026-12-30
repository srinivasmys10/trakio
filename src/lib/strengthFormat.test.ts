import { describe, expect, it } from 'vitest'
import {
  formatSetSummary, formatVolumeKg, formatWeightKg, formatWeightValue, parseWeightInput,
  weightInputFromKg,
} from './strengthFormat'

describe('strength formatting and weight input', () => {
  it('formats canonical kg values in metric or imperial display units', () => {
    expect(formatWeightKg(null, 'metric')).toBe('Bodyweight')
    expect(formatWeightKg(Number.NaN, 'metric')).toBe('Bodyweight')
    expect(formatWeightKg(60, 'metric')).toBe('60 kg')
    expect(formatWeightKg(62.5, 'metric')).toBe('62.5 kg')
    expect(formatWeightKg(60, 'imperial')).toBe('132.3 lb')
    expect(formatWeightValue(60, 'metric')).toBe('60')
    expect(formatWeightValue(60, 'imperial', 1)).toBe('132.3')
    expect(formatWeightValue(null, 'metric')).toBe('')
  })

  it('formats volume compactly and converts units', () => {
    expect(formatVolumeKg(0, 'metric')).toBe('0 kg')
    expect(formatVolumeKg(9999, 'metric')).toBe('9999 kg')
    expect(formatVolumeKg(12345, 'metric')).toBe('12.3k kg')
    expect(formatVolumeKg(12345, 'imperial')).toBe('27.2k lb')
  })

  it('summarises sets including timed and distance sets', () => {
    expect(formatSetSummary({ reps: 8, weightKg: 60 }, 'metric')).toBe('8 reps · 60 kg')
    expect(formatSetSummary({ reps: null, weightKg: null, durationSec: 45, distanceM: null }, 'metric')).toBe('45s')
    expect(formatSetSummary({ reps: null, weightKg: null, durationSec: null, distanceM: 100.5 }, 'metric')).toBe('100.5 m')
    expect(formatSetSummary({ reps: 10, weightKg: null }, 'imperial')).toBe('10 reps')
    expect(formatSetSummary({ reps: null, weightKg: null }, 'metric')).toBe('Not logged')
    expect(formatSetSummary({ reps: 5, weightKg: 60 }, 'imperial')).toBe('5 reps · 132.3 lb')
  })

  it('parses display weight input into canonical kg safely', () => {
    expect(parseWeightInput(' 62,5 ', 'metric')).toBe(62.5)
    expect(parseWeightInput('100', 'imperial')).toBeCloseTo(45.359, 3)
    expect(parseWeightInput('0', 'metric')).toBe(0)
    expect(parseWeightInput('', 'metric')).toBeNull()
    expect(parseWeightInput('heavy', 'metric')).toBeNull()
    expect(weightInputFromKg(null, 'metric')).toBe('')
    expect(weightInputFromKg(62.5, 'metric')).toBe('62.5')
    expect(weightInputFromKg(60, 'imperial')).toBe('132.28')
  })
})
