import { describe, expect, it } from 'vitest'
import {
  REST_TIMER_MAX_SEC, adjustRestTimer, clampDuration, idleRestTimer, pauseRestTimer,
  resetRestTimer, restTimerProgress, restTimerRemainingSec, resumeRestTimer, skipRestTimer,
  startRestTimer, tickRestTimer,
} from './restTimer'

describe('rest timer state machine', () => {
  it('starts, clamps and tracks remaining time without drift', () => {
    const idle = idleRestTimer(90)
    expect(idle).toMatchObject({ durationSec: 90, remainingMs: 90000, running: false, expired: false })
    expect(clampDuration(5000)).toBe(REST_TIMER_MAX_SEC)
    expect(clampDuration(-5)).toBe(0)
    expect(clampDuration(Number.NaN)).toBe(90)

    const started = startRestTimer(120, 1000)
    expect(started).toMatchObject({ running: true, remainingMs: 120000, endAtMs: 121000 })
    expect(restTimerRemainingSec(started)).toBe(120)
    expect(restTimerProgress(started)).toBe(0)

    const ticked = tickRestTimer(started, 31000)
    expect(ticked.remainingMs).toBe(90000)
    expect(restTimerRemainingSec(ticked)).toBe(90)
    expect(restTimerProgress(ticked)).toBeCloseTo(0.25, 5)
    expect(tickRestTimer(ticked, 31000)).toBe(ticked)

    const expired = tickRestTimer(started, 122000)
    expect(expired).toMatchObject({ remainingMs: 0, running: false, endAtMs: null, expired: true })
    expect(restTimerRemainingSec(expired)).toBe(0)
    expect(restTimerProgress(expired)).toBe(1)
  })

  it('pauses, resumes and adjusts a running or paused timer', () => {
    const started = startRestTimer(60, 0)
    const paused = pauseRestTimer(started, 20000)
    expect(paused).toMatchObject({ running: false, remainingMs: 40000, endAtMs: null, expired: false })
    expect(pauseRestTimer(paused, 30000)).toBe(paused)

    const resumed = resumeRestTimer(paused, 100000)
    expect(resumed).toMatchObject({ running: true, remainingMs: 40000, endAtMs: 140000 })
    expect(resumeRestTimer(resumed, 110000)).toBe(resumed)

    const longer = adjustRestTimer(resumed, 15, 110000)
    expect(longer.remainingMs).toBe(45000)
    expect(longer.endAtMs).toBe(155000)
    expect(longer.durationSec).toBe(60)

    const shorter = adjustRestTimer(paused, -15, 30000)
    expect(shorter).toMatchObject({ running: false, remainingMs: 25000, endAtMs: null })

    const clamped = adjustRestTimer(started, 5000, 0)
    expect(clamped.remainingMs).toBe(REST_TIMER_MAX_SEC * 1000)
    expect(clamped.durationSec).toBe(REST_TIMER_MAX_SEC)

    const finished = adjustRestTimer(started, -60, 0)
    expect(finished).toMatchObject({ running: false, remainingMs: 0, expired: true })
    expect(adjustRestTimer(started, Number.NaN, 0)).toBe(started)
  })

  it('handles skip, reset and zero-duration starts', () => {
    const started = startRestTimer(30, 0)
    expect(skipRestTimer(started)).toMatchObject({ running: false, remainingMs: 0, expired: false })
    expect(resetRestTimer(started)).toMatchObject({ running: false, remainingMs: 30000, endAtMs: null, expired: false })
    expect(resetRestTimer({ ...skipRestTimer(started), durationSec: 45 }).remainingMs).toBe(45000)

    const zero = startRestTimer(0, 0)
    expect(zero).toMatchObject({ running: false, remainingMs: 0, expired: true })
    expect(resumeRestTimer(zero, 10)).toBe(zero)
    expect(tickRestTimer(idleRestTimer(), 10).running).toBe(false)
  })
})
