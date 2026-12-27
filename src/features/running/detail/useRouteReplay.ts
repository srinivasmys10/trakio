import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  advanceReplayClock, replayFrameAt, replayPaintBucket, replayProgress, replayRate, shouldPaintReplayFrame,
  type ReplayFrame, type ReplayProgress, type RouteReplay,
} from './routeReplay'

// ─── Replay clock hook ────────────────────────────────────────────────────────
// Plays the route back at a comfortable pace rather than real time. The replay
// clock lives here; RouteDiagram and RouteMap draw the frame it produces.

export const REPLAY_SPEEDS = [1, 2, 4, 8] as const
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number]
/** The default pace: a 30 s moving timeline plays in ~7.5 s. */
export const REPLAY_DEFAULT_SPEED: ReplaySpeed = 4
/** Timeline slider resolution (100 steps: 1% per arrow key, Home/End supported natively). */
export const REPLAY_SCRUB_STEPS = 100

export interface RouteReplayState {
  timeMs: number
  playing: boolean
  speed: ReplaySpeed
  frame: ReplayFrame | null
  progress: ReplayProgress | null
  durationMs: number
  skippedMs: number
  atEnd: boolean
  toggle: () => void
  seek: (timeMs: number) => void
  changeSpeed: (speed: ReplaySpeed) => void
  play: () => void
  pause: () => void
}

/**
 * Replay state for one route. Mount with a key tied to the route/activity so a
 * new route starts at the beginning, paused.
 */
export function useRouteReplay(replay: RouteReplay | null): RouteReplayState {
  const [timeMs, setTimeMs] = useState(0)
  const timeRef = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<ReplaySpeed>(REPLAY_DEFAULT_SPEED)
  const durationMs = replay?.durationMs ?? 0

  useEffect(() => {
    if (!playing || !replay) return
    let raf = 0
    let last: number | null = null
    let paintedBucket = -1
    // 1× replays the whole route in ~30 s, regardless of its real length.
    const rate = replayRate(replay.durationMs, speed)
    // With reduced motion, refresh the marker a few times a second instead of every frame.
    let reduced = false
    let motionQuery: MediaQueryList | null = null
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
        reduced = motionQuery.matches
      }
    } catch { /* matchMedia unavailable */ }
    const onMotionChange = (event: MediaQueryListEvent) => { reduced = event.matches }
    try { motionQuery?.addEventListener?.('change', onMotionChange) } catch { /* legacy matchMedia */ }
    const tick = (now: number) => {
      if (last === null) last = now
      const step = advanceReplayClock(timeRef.current, now - last, rate, replay.durationMs)
      last = now
      timeRef.current = step.timeMs
      if (shouldPaintReplayFrame(step.timeMs, reduced, paintedBucket, step.done)) {
        paintedBucket = replayPaintBucket(step.timeMs)
        setTimeMs(step.timeMs)
      }
      if (step.done) {
        setPlaying(false)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      try { motionQuery?.removeEventListener?.('change', onMotionChange) } catch { /* legacy matchMedia */ }
    }
  }, [playing, replay, speed])

  const play = useCallback(() => {
    if (!replay) return
    if (timeRef.current >= replay.durationMs) {
      timeRef.current = 0
      setTimeMs(0)
    }
    setPlaying(true)
  }, [replay])

  const pause = useCallback(() => {
    if (!replay) return
    // Reduced-motion painting can lag the internal clock by one bucket; settle on pause.
    setTimeMs(timeRef.current)
    setPlaying(false)
  }, [replay])

  const toggle = useCallback(() => {
    if (!replay) return
    if (playing) pause()
    else play()
  }, [replay, playing, play, pause])

  const seek = useCallback((nextMs: number) => {
    if (!replay) return
    const clamped = Number.isFinite(nextMs) ? Math.max(0, Math.min(replay.durationMs, nextMs)) : 0
    timeRef.current = clamped
    setTimeMs(clamped)
  }, [replay])

  const changeSpeed = useCallback((next: ReplaySpeed) => setSpeed(next), [])
  const frame = useMemo(() => (replay ? replayFrameAt(replay, timeMs) : null), [replay, timeMs])
  const progress = useMemo(() => (replay && frame ? replayProgress(replay, frame) : null), [replay, frame])
  return {
    timeMs,
    playing,
    speed,
    frame,
    progress,
    durationMs,
    skippedMs: replay?.skippedMs ?? 0,
    atEnd: replay !== null && timeMs >= replay.durationMs,
    toggle,
    seek,
    changeSpeed,
    play,
    pause,
  }
}
