// ─── Rest timer state machine (Phase 2B) ─────────────────────────────────────
// Pure, clock-injected timer math so UI throttling/backgrounding cannot drift:
// running timers store an absolute end time and recompute remaining time on
// every tick/resume. The React component owns the interval and alerts.

export const REST_TIMER_MAX_SEC = 3600
export const REST_TIMER_ADJUST_SEC = 15

export interface RestTimerState {
  durationSec: number
  remainingMs: number
  running: boolean
  endAtMs: number | null
  expired: boolean
}

export function idleRestTimer(durationSec = 90): RestTimerState {
  const safe = clampDuration(durationSec)
  return {
    durationSec: safe,
    remainingMs: safe * 1000,
    running: false,
    endAtMs: null,
    expired: false,
  }
}

export function clampDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return 90
  return Math.min(REST_TIMER_MAX_SEC, Math.max(0, Math.round(seconds)))
}

export function startRestTimer(durationSec: number, nowMs: number): RestTimerState {
  const safe = clampDuration(durationSec)
  const remainingMs = safe * 1000
  if (remainingMs <= 0) {
    return { durationSec: safe, remainingMs: 0, running: false, endAtMs: null, expired: true }
  }
  return {
    durationSec: safe,
    remainingMs,
    running: true,
    endAtMs: nowMs + remainingMs,
    expired: false,
  }
}

export function tickRestTimer(state: RestTimerState, nowMs: number): RestTimerState {
  if (!state.running || state.endAtMs === null) return state
  const remainingMs = Math.max(0, state.endAtMs - nowMs)
  if (remainingMs <= 0) {
    return { ...state, remainingMs: 0, running: false, endAtMs: null, expired: true }
  }
  if (remainingMs === state.remainingMs) return state
  return { ...state, remainingMs }
}

export function pauseRestTimer(state: RestTimerState, nowMs: number): RestTimerState {
  if (!state.running || state.endAtMs === null) return state
  const remainingMs = Math.max(0, state.endAtMs - nowMs)
  return {
    ...state,
    remainingMs,
    running: false,
    endAtMs: null,
    expired: remainingMs <= 0,
  }
}

export function resumeRestTimer(state: RestTimerState, nowMs: number): RestTimerState {
  if (state.running || state.expired) return state
  if (state.remainingMs <= 0) return { ...state, expired: true }
  return {
    ...state,
    running: true,
    endAtMs: nowMs + state.remainingMs,
    expired: false,
  }
}

export function adjustRestTimer(state: RestTimerState, deltaSec: number, nowMs: number): RestTimerState {
  if (!Number.isFinite(deltaSec)) return state
  const base = state.running && state.endAtMs !== null
    ? Math.max(0, state.endAtMs - nowMs)
    : state.remainingMs
  const next = Math.min(REST_TIMER_MAX_SEC * 1000, Math.max(0, base + deltaSec * 1000))
  if (next <= 0) {
    return { ...state, remainingMs: 0, running: false, endAtMs: null, expired: true }
  }
  const durationSec = Math.max(state.durationSec, Math.ceil(next / 1000))
  return {
    ...state,
    durationSec,
    remainingMs: next,
    running: state.running,
    endAtMs: state.running ? nowMs + next : null,
    expired: false,
  }
}

export function skipRestTimer(state: RestTimerState): RestTimerState {
  return { ...state, remainingMs: 0, running: false, endAtMs: null, expired: false }
}

export function resetRestTimer(state: RestTimerState): RestTimerState {
  const remainingMs = state.durationSec * 1000
  return { ...state, remainingMs, running: false, endAtMs: null, expired: false }
}

export function restTimerRemainingSec(state: RestTimerState): number {
  return Math.max(0, Math.ceil(state.remainingMs / 1000))
}

export function restTimerProgress(state: RestTimerState): number {
  if (state.durationSec <= 0) return 0
  const total = state.durationSec * 1000
  return Math.min(1, Math.max(0, 1 - state.remainingMs / total))
}
