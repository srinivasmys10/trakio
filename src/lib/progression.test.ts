import { describe, expect, it } from 'vitest'
import {
  PROGRESSION_LIMITS, PROGRESSION_RULE_KINDS, configForRule, isProgressionRuleKind, resolveRuleConfig,
  sanitizeRuleConfig, suggestProgression, validateProgressionRuleConfig,
} from './progression'
import type { StrengthSession, StrengthSet } from '../types'

let seq = 0
function set(reps: number | null, weightKg: number | null, overrides: Partial<StrengthSet> = {}): StrengthSet {
  seq += 1
  return {
    id: `20000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    position: seq,
    reps,
    weightKg,
    setKind: 'working',
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    repsLeft: null,
    repsRight: null,
    note: null,
    ...overrides,
  }
}

function session(id: string, startedAt: string, sets: StrengthSet[], exerciseId = 1): StrengthSession {
  return {
    id,
    name: 'Workout',
    notes: null,
    startedAt,
    endedAt: startedAt,
    durationSec: 1800,
    timezone: 'UTC',
    localDate: startedAt.slice(0, 10),
    isDeload: false,
    source: 'manual',
    sourceUid: null,
    clientUpdatedAt: startedAt,
    exercises: [{
      id: `ex-${id}`,
      exerciseId,
      exerciseName: 'Back Squat',
      position: 0,
      notes: null,
      restSec: 120,
      sets,
    }],
  }
}

describe('progression rule configuration', () => {
  it('resolves defaults, clamps values and validates shapes', () => {
    expect(PROGRESSION_RULE_KINDS).toEqual(['linear', 'double', 'volume', 'amrap'])
    expect(isProgressionRuleKind('double')).toBe(true)
    expect(isProgressionRuleKind('wave')).toBe(false)
    expect(resolveRuleConfig('double', undefined)).toEqual({
      incrementKg: 2.5, minReps: 8, maxReps: 12, targetSets: 3, targetReps: 8, deloadPercent: 10,
    })
    expect(resolveRuleConfig('linear', { increment_kg: 999, min_reps: 12, max_reps: 6, target_sets: 0 })).toMatchObject({
      incrementKg: PROGRESSION_LIMITS.incrementKgMax,
      minReps: 12,
      maxReps: 12,
      targetSets: PROGRESSION_LIMITS.setsMin,
    })
    const config = sanitizeRuleConfig(configForRule('double', {
      incrementKg: 5, minReps: 6, maxReps: 10, targetSets: 4, targetReps: 8, deloadPercent: 15, rationale: '  add 5kg  ',
    }))
    expect(config).toEqual({
      increment_kg: 5, min_reps: 6, max_reps: 10, target_sets: 4, target_reps: 8, deload_percent: 15, rationale: 'add 5kg',
    })
    expect(validateProgressionRuleConfig('double', config)).toBeNull()
    expect(validateProgressionRuleConfig('double', { min_reps: 12, max_reps: 8 })).toMatch(/Maximum reps/)
    expect(validateProgressionRuleConfig('double', { increment_kg: 0 })).toMatch(/Increment/)
    expect(validateProgressionRuleConfig('double', { target_sets: 0 })).toMatch(/target sets/)
    expect(validateProgressionRuleConfig('volume', { deload_percent: 100 })).toMatch(/Deload/)
    expect(validateProgressionRuleConfig('amrap', { rationale: 'x'.repeat(201) })).toMatch(/rationale/)
    expect(validateProgressionRuleConfig('wave' as never, {})).toMatch(/valid progression/)
    expect(sanitizeRuleConfig({ increment_kg: Number.NaN, rationale: '   ' })).toEqual({})
  })
})

describe('progression suggestions', () => {
  it('returns null without history and ignores non-working sets', () => {
    expect(suggestProgression(1, 'Squat', [], undefined)).toBeNull()
    const onlyWarmup = session('a', '2026-12-01T08:00:00Z', [set(8, 100, { setKind: 'warmup' })])
    expect(suggestProgression(1, 'Squat', [onlyWarmup])).toBeNull()
  })

  it('applies linear progression after hitting all sets', () => {
    const rule = { kind: 'linear' as const, config: { increment_kg: 5, target_reps: 5, target_sets: 3 } }
    const hit = session('a', '2026-12-01T08:00:00Z', [set(5, 100), set(5, 100), set(5, 100)])
    const suggestion = suggestProgression(1, 'Squat', [hit], rule)
    expect(suggestion).toMatchObject({
      kind: 'linear',
      lastWeightKg: 100,
      suggestedWeightKg: 105,
      suggestedSets: 3,
      suggestedReps: 5,
      suggestedDeload: false,
    })
    expect(suggestion?.rationale).toMatch(/add 5 kg/)

    const missed = session('b', '2026-12-01T08:00:00Z', [set(5, 100), set(4, 100), set(5, 100)])
    expect(suggestProgression(1, 'Squat', [missed], rule)).toMatchObject({
      suggestedWeightKg: 100,
      suggestedSets: 3,
      suggestedReps: 5,
    })
  })

  it('applies double progression: add reps, then weight at the top of the range', () => {
    const rule = { kind: 'double' as const, config: { increment_kg: 2.5, min_reps: 8, max_reps: 12, target_sets: 3 } }
    const middle = session('a', '2026-12-01T08:00:00Z', [set(8, 100), set(8, 100), set(8, 100)])
    expect(suggestProgression(1, 'Squat', [middle], rule)).toMatchObject({
      suggestedWeightKg: 100,
      suggestedReps: 9,
      suggestedSets: 3,
    })
    const top = session('b', '2026-12-01T08:00:00Z', [set(12, 100), set(12, 100), set(12, 100)])
    expect(suggestProgression(1, 'Squat', [top], rule)).toMatchObject({
      suggestedWeightKg: 102.5,
      suggestedReps: 8,
    })
    const below = session('c', '2026-12-01T08:00:00Z', [set(6, 100), set(6, 100), set(6, 100)])
    expect(suggestProgression(1, 'Squat', [below], rule)).toMatchObject({
      suggestedWeightKg: 100,
      suggestedReps: 8,
    })
  })

  it('applies volume progression and AMRAP progression', () => {
    const volumeRule = { kind: 'volume' as const, config: { increment_kg: 2.5, target_sets: 4, target_reps: 10 } }
    const twoSets = session('a', '2026-12-01T08:00:00Z', [set(10, 100), set(10, 100)])
    expect(suggestProgression(1, 'Squat', [twoSets], volumeRule)).toMatchObject({
      suggestedWeightKg: 100,
      suggestedSets: 3,
      suggestedReps: 10,
    })
    const fourSets = session('b', '2026-12-01T08:00:00Z', [set(10, 100), set(10, 100), set(10, 100), set(10, 100)])
    expect(suggestProgression(1, 'Squat', [fourSets], volumeRule)).toMatchObject({
      suggestedWeightKg: 102.5,
      suggestedSets: 4,
    })

    const amrapRule = { kind: 'amrap' as const, config: { increment_kg: 5, target_reps: 8, max_reps: 10, target_sets: 3 } }
    const amrapHit = session('c', '2026-12-01T08:00:00Z', [set(8, 100), set(8, 100), set(11, 100)])
    expect(suggestProgression(1, 'Squat', [amrapHit], amrapRule)).toMatchObject({
      suggestedWeightKg: 105,
      suggestedSets: 3,
      suggestedReps: 8,
    })
    const amrapMiss = session('d', '2026-12-01T08:00:00Z', [set(8, 100), set(8, 100), set(8, 100)])
    expect(suggestProgression(1, 'Squat', [amrapMiss], amrapRule)).toMatchObject({
      suggestedWeightKg: 100,
      suggestedSets: 3,
    })
  })

  it('suggests a manual deload after two consecutive missed target sessions', () => {
    const rule = { kind: 'double' as const, config: { increment_kg: 2.5, min_reps: 8, max_reps: 12, target_sets: 3, target_reps: 8, deload_percent: 10 } }
    const miss1 = session('a', '2026-12-01T08:00:00Z', [set(6, 100), set(6, 100), set(6, 100)])
    const miss2 = session('b', '2026-12-05T08:00:00Z', [set(7, 100), set(7, 100), set(7, 100)])
    const suggestion = suggestProgression(1, 'Squat', [miss1, miss2], rule)
    expect(suggestion).toMatchObject({
      suggestedDeload: true,
      lastWeightKg: 100,
      suggestedWeightKg: 90,
      suggestedSets: 2,
      suggestedReps: 8,
      basedOnSessionId: 'b',
    })
    expect(suggestion?.rationale).toMatch(/deload/i)
    // One hit in between resets the streak.
    const hit = session('c', '2026-12-03T08:00:00Z', [set(8, 100), set(8, 100), set(8, 100)])
    expect(suggestProgression(1, 'Squat', [miss1, hit, miss2], rule)?.suggestedDeload).toBe(false)
  })

  it('supports bodyweight sets, exclusions and session ordering', () => {
    const bw = session('a', '2026-12-01T08:00:00Z', [set(10, null), set(10, null)])
    const suggestion = suggestProgression(1, 'Pull-up', [bw])
    expect(suggestion).toMatchObject({
      lastWeightKg: null,
      suggestedWeightKg: null,
      suggestedSets: 3,
      suggestedReps: 11,
    })
    expect(suggestion?.nextTarget).not.toMatch(/kg/)

    const later = session('b', '2026-12-10T08:00:00Z', [set(5, 200)])
    expect(suggestProgression(1, 'Squat', [later, bw])?.lastWeightKg).toBe(200)
    expect(suggestProgression(1, 'Squat', [later, bw], undefined, { excludeSessionId: 'b' })?.lastWeightKg).toBeNull()
    expect(suggestProgression(999, 'Unknown', [bw])).toBeNull()
  })
})
