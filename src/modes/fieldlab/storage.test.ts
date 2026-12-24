import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_LAB,
  RUNNING_TRIALS,
  labKey,
  loadLab,
  sanitizeLab,
  saveLab,
  type LabState,
} from './storage'

const memory = new Map<string, string>()
const storage = {
  get length() { return memory.size },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.get(key) ?? null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key) },
  setItem: (key: string, value: string) => { memory.set(key, value) },
}

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('localStorage', storage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Field Lab local cache', () => {
  it('sanitizes experiments, check-ins, tags and trials', () => {
    const lab = sanitizeLab({
      experiments: [
        {
          id: 'exp_1',
          name: 'Dawn vs Dusk',
          hypothesis: 'Mornings win',
          armA: 'Morning',
          armB: 'Evening',
          durationDays: 999,
          focus: 'Time only',
          startDate: '2026-12-21',
          status: 'ended',
          outcome: 'A',
        },
        { id: '', name: 'missing id' },
      ],
      activeId: 'exp_1',
      armMode: 'daily',
      checkIns: [
        { date: '2026-12-21', experimentId: 'exp_1', arm: 'A', score: 4, note: 'Felt sharp' },
        { date: '2026-12-22', experimentId: 'unknown', arm: 'A', score: 3 },
        { date: '2026-12-23', experimentId: 'exp_1', arm: 'C', score: 3 },
        { date: '2026-12-24', experimentId: 'exp_1', arm: 'B', score: 0 },
      ],
      tags: { exp_1: { '1': 'A', '2': 'both', '3': 'bad' }, unknown: { '1': 'A' } },
      runningTrials: ['consistency', 'nope', 'consistency'],
    })
    expect(lab.experiments).toHaveLength(1)
    expect(lab.experiments[0]).toMatchObject({ durationDays: 180, status: 'ended', outcome: 'A' })
    expect(lab.activeId).toBe('exp_1')
    expect(lab.armMode).toBe('daily')
    expect(lab.checkIns).toEqual([
      { date: '2026-12-21', experimentId: 'exp_1', arm: 'A', score: 4, note: 'Felt sharp' },
      // Finite scores are clamped to 1–5 rather than dropped.
      { date: '2026-12-24', experimentId: 'exp_1', arm: 'B', score: 1, note: '' },
    ])
    expect(lab.tags).toEqual({ exp_1: { '1': 'A', '2': 'both' } })
    expect(lab.runningTrials).toEqual(['consistency', 'consistency'])
    expect(RUNNING_TRIALS.map(trial => trial.id)).toEqual(['consistency', 'distance', 'pace'])
    expect(sanitizeLab(null)).toEqual(EMPTY_LAB)
  })

  it('round-trips per user in localStorage', () => {
    const state: LabState = {
      ...EMPTY_LAB,
      experiments: [{
        id: 'exp_1',
        name: 'Dawn vs Dusk',
        hypothesis: '',
        armA: 'Morning',
        armB: 'Evening',
        durationDays: 14,
        focus: '',
        startDate: '2026-12-21',
        status: 'active',
        endedOn: null,
        outcome: null,
      }],
      activeId: 'exp_1',
    }
    saveLab('user-a', state)
    expect(labKey('user-a')).toBe('trakio:fieldlab:v1:user-a')
    expect(loadLab('user-a').experiments).toHaveLength(1)
    expect(loadLab('user-b').experiments).toEqual([])
  })
})
