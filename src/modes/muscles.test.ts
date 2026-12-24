import { describe, expect, it } from 'vitest'
import { canonicalMuscle, canonicalMuscles, muscleLoad, muscleName } from './muscles'

describe('muscle names', () => {
  it('folds free-text impact areas onto one list', () => {
    expect(canonicalMuscle('Delts')).toBe('shoulders')
    expect(canonicalMuscle('pecs')).toBe('chest')
    expect(canonicalMuscle('Quadriceps')).toBe('quads')
    expect(canonicalMuscle('abs')).toBe('core')
    expect(canonicalMuscle('lower_back')).toBe('lower back')
    expect(canonicalMuscle('lats')).toBe('lats')
    expect(canonicalMuscle('hip-flexors')).toBe('hip flexors')
    expect(canonicalMuscle('banana')).toBeNull()
    expect(canonicalMuscle('  ')).toBeNull()
  })

  it('keeps order and drops duplicates', () => {
    expect(canonicalMuscles(['glutes', 'Glute med', 'hamstrings', 'nonsense'])).toEqual(['glutes', 'hamstrings'])
  })

  it('labels known and unknown areas', () => {
    expect(muscleName('delts')).toBe('Shoulders')
    expect(muscleName('serratus_anterior')).toBe('Serratus anterior')
    expect(muscleName('')).toBe('Untagged')
  })

  it('weights primary movers double and sorts by load', () => {
    expect(muscleLoad([['quads', 'glutes'], ['glutes', 'hamstrings']])).toEqual([
      { area: 'glutes', score: 3 },
      { area: 'quads', score: 2 },
      { area: 'hamstrings', score: 1 },
    ])
  })
})
