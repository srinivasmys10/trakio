// ─── Auto-pause state machine (pure) ──────────────────────────────────────────
// PLAN.md §3.4.5. Enters auto-pause when speed stays below `pauseSpeedMps` for
// `pauseAfterMs`, back-dated to when the slowdown began, so moving time drops
// the whole stop. Resumes after `resumeFixes` consecutive samples at or above
// `resumeSpeedMps`, from the first of those samples. Speed comes from GPS
// (Doppler) when available, otherwise from smoothed positions.

import type { PauseInterval } from './trackTypes'

export interface AutoPauseOptions {
  pauseSpeedMps: number
  pauseAfterMs: number
  resumeSpeedMps: number
  resumeFixes: number
}

export interface AutoPauseDetector {
  push: (tMs: number, speedMps: number) => void
  /** Closes any open auto-pause (e.g. the user pressed Pause) and resets the detector. */
  interrupt: (tMs: number) => void
  isPaused: () => boolean
  /** Closed intervals, plus the open one ending at `nowMs` when given. */
  intervals: (nowMs?: number) => PauseInterval[]
}

export function createAutoPauseDetector(options: AutoPauseOptions): AutoPauseDetector {
  const closed: PauseInterval[] = []
  let paused = false
  let openStart = 0
  let lowSince: number | null = null
  let resumeRun: number[] = []

  const push = (tMs: number, speedMps: number) => {
    if (!Number.isFinite(tMs) || !Number.isFinite(speedMps)) return
    if (!paused) {
      if (speedMps < options.pauseSpeedMps) {
        if (lowSince === null) lowSince = tMs
        if (tMs - lowSince >= options.pauseAfterMs) {
          paused = true
          openStart = lowSince
          resumeRun = []
        }
      } else {
        lowSince = null
      }
      return
    }
    if (speedMps >= options.resumeSpeedMps) {
      resumeRun.push(tMs)
      if (resumeRun.length >= Math.max(1, options.resumeFixes)) {
        const endMs = resumeRun[0]
        if (endMs > openStart) closed.push({ startMs: openStart, endMs, kind: 'auto' })
        paused = false
        lowSince = null
        resumeRun = []
      }
    } else {
      resumeRun = []
    }
  }

  const interrupt = (tMs: number) => {
    if (paused && tMs > openStart) closed.push({ startMs: openStart, endMs: tMs, kind: 'auto' })
    paused = false
    lowSince = null
    resumeRun = []
  }

  const intervals = (nowMs?: number) => {
    const out = closed.map(p => ({ ...p }))
    if (paused && nowMs !== undefined && nowMs > openStart) out.push({ startMs: openStart, endMs: nowMs, kind: 'auto' })
    return out
  }

  return { push, interrupt, isPaused: () => paused, intervals }
}
