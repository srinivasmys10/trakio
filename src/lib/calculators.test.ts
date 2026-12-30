import { describe, expect, it } from 'vitest'
import {
  bmiCategory, buildWarmupRamp, calculateBmi, calculateDots, calculatePlates,
  calculateRpeLoad, calculateWilks, estimateOneRepMax, loadForRepsAndRpe,
  rpeOneRepMax,
} from './calculators'

describe('estimateOneRepMax', () => {
  it.each([
    [100, 1, 100],
    [100, 5, 116.67],
    [60, 10, 80],
    [80, 12, 112],
  ])('Epley %d kg × %d reps → %d kg', (weight, reps, expected) => {
    const result = estimateOneRepMax(weight, reps)
    expect(result).toEqual({ ok: true, value: expected })
  })

  it('validates weight and rep range', () => {
    expect(estimateOneRepMax(0, 5).ok).toBe(false)
    expect(estimateOneRepMax(Number.NaN, 5).ok).toBe(false)
    expect(estimateOneRepMax(100, 0).ok).toBe(false)
    expect(estimateOneRepMax(100, 13).ok).toBe(false)
    expect(estimateOneRepMax(100, 5.5).ok).toBe(false)
    expect(estimateOneRepMax(5000, 5).ok).toBe(false)
  })
})

describe('calculatePlates', () => {
  it('loads plates largest-first per side', () => {
    const result = calculatePlates(100, 20, [25, 20, 15, 10, 5, 2.5, 1.25])
    expect(result).toEqual({
      ok: true,
      value: {
        targetKg: 100,
        barKg: 20,
        perSide: [
          { plateKg: 25, count: 1 },
          { plateKg: 15, count: 1 },
        ],
        loadedKg: 100,
        remainderKg: 0,
      },
    })
  })

  it('reports a remainder when the target cannot be loaded exactly', () => {
    const result = calculatePlates(101, 20, [25, 20, 10])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.loadedKg).toBe(90)
    expect(result.value.remainderKg).toBe(11)
    expect(result.value.perSide).toEqual([{ plateKg: 25, count: 1 }, { plateKg: 10, count: 1 }])
  })

  it('handles an empty bar and rejects invalid inputs', () => {
    expect(calculatePlates(20, 20)).toMatchObject({ ok: true, value: { perSide: [], loadedKg: 20 } })
    expect(calculatePlates(10, 20).ok).toBe(false)
    expect(calculatePlates(60, -1).ok).toBe(false)
    expect(calculatePlates(Number.POSITIVE_INFINITY, 20).ok).toBe(false)
    expect(calculatePlates(60, 20, []).ok).toBe(false)
    expect(calculatePlates(60, 20, [0, -5]).ok).toBe(false)
  })
})

describe('buildWarmupRamp', () => {
  it('rounds steps to the bar and increment and never exceeds working weight', () => {
    const result = buildWarmupRamp(100)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toEqual([
      { percent: 40, reps: 10, weightKg: 40 },
      { percent: 60, reps: 8, weightKg: 60 },
      { percent: 80, reps: 5, weightKg: 80 },
    ])
  })

  it('clamps light weights to the bar weight', () => {
    const result = buildWarmupRamp(25, { barKg: 20, incrementKg: 2.5 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.every(step => step.weightKg === 20 || step.weightKg === 25)).toBe(true)
    expect(result.value.every(step => step.weightKg <= 25 && step.weightKg >= 20)).toBe(true)
  })

  it('validates inputs and steps', () => {
    expect(buildWarmupRamp(10, { barKg: 20 }).ok).toBe(false)
    expect(buildWarmupRamp(0).ok).toBe(false)
    expect(buildWarmupRamp(100, { incrementKg: 0 }).ok).toBe(false)
    expect(buildWarmupRamp(100, { steps: [] }).ok).toBe(false)
    expect(buildWarmupRamp(100, { steps: [{ percent: 100, reps: 5 }] }).ok).toBe(false)
    expect(buildWarmupRamp(100, { steps: [{ percent: 50, reps: 0 }] }).ok).toBe(false)
  })
})

describe('RPE load calculators', () => {
  it('estimates 1RM and target load consistently', () => {
    const oneRm = rpeOneRepMax(100, 5, 8)
    expect(oneRm.ok).toBe(true)
    if (!oneRm.ok) return
    // effective reps = 5 + (10 - 8) = 7; 100 * (1 + 7/30)
    expect(oneRm.value).toBe(123.33)

    const target = loadForRepsAndRpe(oneRm.value, 5, 8)
    expect(target.ok).toBe(true)
    if (!target.ok) return
    expect(target.value).toBeGreaterThan(90)
    expect(target.value).toBeLessThan(oneRm.value)

    const combined = calculateRpeLoad({
      weightKg: 100, reps: 5, rpe: 8, targetReps: 5, targetRpe: 8,
    })
    expect(combined).toEqual({ ok: true, value: { oneRepMaxKg: oneRm.value, targetLoadKg: target.value } })
  })

  it('rejects fractional reps and out-of-range RPE', () => {
    expect(rpeOneRepMax(100, 5, 11).ok).toBe(false)
    expect(rpeOneRepMax(100, 5, 7.3).ok).toBe(false)
    expect(rpeOneRepMax(100, 0, 8).ok).toBe(false)
    expect(loadForRepsAndRpe(100, 13, 8).ok).toBe(false)
    expect(loadForRepsAndRpe(0, 5, 8).ok).toBe(false)
  })
})

describe('BMI and strength scores', () => {
  it('calculates BMI and categories', () => {
    expect(calculateBmi(70, 175)).toEqual({ ok: true, value: { bmi: 22.9, category: 'Healthy range' } })
    expect(calculateBmi(50, 180)).toMatchObject({ ok: true, value: { category: 'Underweight' } })
    expect(bmiCategory(18.5)).toBe('Healthy range')
    expect(bmiCategory(25)).toBe('Overweight')
    expect(bmiCategory(30)).toBe('Obese')
    expect(calculateBmi(0, 175).ok).toBe(false)
    expect(calculateBmi(70, 0).ok).toBe(false)
    expect(calculateBmi(70, Number.NaN).ok).toBe(false)
  })

  it('calculates DOTS and Wilks scores', () => {
    const dots = calculateDots({ totalKg: 500, bodyWeightKg: 80, sex: 'male' })
    expect(dots.ok).toBe(true)
    if (dots.ok) {
      expect(dots.value.formula).toBe('DOTS')
      expect(dots.value.score).toBeGreaterThan(300)
      expect(dots.value.score).toBeLessThan(600)
    }
    const wilks = calculateWilks({ totalKg: 300, bodyWeightKg: 60, sex: 'female' })
    expect(wilks.ok).toBe(true)
    if (wilks.ok) {
      expect(wilks.value.formula).toBe('Wilks')
      expect(wilks.value.score).toBeGreaterThan(200)
      expect(wilks.value.score).toBeLessThan(600)
    }
    expect(calculateDots({ totalKg: 0, bodyWeightKg: 80, sex: 'male' }).ok).toBe(false)
    expect(calculateDots({ totalKg: 500, bodyWeightKg: 5, sex: 'male' }).ok).toBe(false)
    expect(calculateWilks({ totalKg: 500, bodyWeightKg: 80, sex: 'other' as never }).ok).toBe(false)
  })
})
