import { useCallback, useEffect, useRef, useState } from 'react'
import {
  adjustRestTimer, idleRestTimer, pauseRestTimer, resetRestTimer, resumeRestTimer,
  skipRestTimer, startRestTimer, tickRestTimer, type RestTimerState,
} from '../../lib/restTimer'

export interface RestTimerController {
  state: RestTimerState
  start: (durationSec: number) => void
  pause: () => void
  resume: () => void
  adjust: (deltaSec: number) => void
  skip: () => void
  reset: () => void
}

function audioCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined
  return window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
}

/** Creates/resumes a shared audio context during the logging user gesture. */
function unlockAudio(ref: { current: AudioContext | null }): AudioContext | null {
  try {
    if (ref.current && ref.current.state !== 'closed') {
      if (ref.current.state === 'suspended') void ref.current.resume().catch(() => undefined)
      return ref.current
    }
    const AudioCtor = audioCtor()
    if (!AudioCtor) return null
    const ctx = new AudioCtor()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    ref.current = ctx
    return ctx
  } catch {
    return null
  }
}

function beep(ctx: AudioContext | null): void {
  try {
    if (!ctx || ctx.state === 'closed') return
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.22)
  } catch {
    /* audio is best-effort */
  }
}

/** Clock-injected rest timer state with a 250 ms UI tick and completion alert. */
export function useRestTimer(onDone?: () => void): RestTimerController {
  const [state, setState] = useState<RestTimerState>(() => idleRestTimer(90))
  const doneRef = useRef(onDone)
  const notifiedRef = useRef(false)
  const audioRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    doneRef.current = onDone
  }, [onDone])

  const start = useCallback((durationSec: number) => {
    notifiedRef.current = false
    // Start() runs inside the "log set" tap, so unlock audio before expiry.
    unlockAudio(audioRef)
    setState(startRestTimer(durationSec, Date.now()))
  }, [])

  const pause = useCallback(() => {
    setState(current => pauseRestTimer(current, Date.now()))
  }, [])

  const resume = useCallback(() => {
    notifiedRef.current = false
    setState(current => resumeRestTimer(current, Date.now()))
  }, [])

  const adjust = useCallback((deltaSec: number) => {
    setState(current => adjustRestTimer(current, deltaSec, Date.now()))
  }, [])

  const skip = useCallback(() => {
    setState(current => skipRestTimer(current))
  }, [])

  const reset = useCallback(() => {
    notifiedRef.current = false
    setState(current => resetRestTimer(current))
  }, [])

  useEffect(() => {
    if (!state.running) return
    const id = setInterval(() => {
      setState(current => tickRestTimer(current, Date.now()))
    }, 250)
    return () => clearInterval(id)
  }, [state.running])

  useEffect(() => {
    if (state.expired && !notifiedRef.current) {
      notifiedRef.current = true
      beep(audioRef.current)
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(220)
      } catch { /* ignore */ }
      doneRef.current?.()
    }
  }, [state.expired])

  useEffect(() => {
    if (!state.running) return
    const tick = () => setState(current => tickRestTimer(current, Date.now()))
    const onVisible = () => { if (document.visibilityState === 'visible') tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [state.running])

  useEffect(() => () => {
    const ctx = audioRef.current
    audioRef.current = null
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined)
    }
  }, [])

  return { state, start, pause, resume, adjust, skip, reset }
}
