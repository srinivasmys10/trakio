import { describe, expect, it } from 'vitest'
import { parseSteps } from './exerciseSteps'

describe('parseSteps', () => {
  it('splits lines and strips list markers', () => {
    expect(parseSteps({ description: '1. Brace\n- Lower slowly\n• Drive up', default_sets: 3, default_reps: '10' }))
      .toEqual(['Brace', 'Lower slowly', 'Drive up'])
  })
  it('falls back to sentences, then the dose', () => {
    expect(parseSteps({ description: 'Brace hard. Lower slowly.', default_sets: 3, default_reps: '10' })).toEqual(['Brace hard.', 'Lower slowly.'])
    expect(parseSteps({ description: '', default_sets: 1, default_reps: '8' })).toEqual(['Complete 1 set of 8 reps.'])
  })
})
