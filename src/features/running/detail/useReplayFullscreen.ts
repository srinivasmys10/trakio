import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { FullscreenMode } from './replayFullscreen'
import { enterNativeFullscreen, exitNativeFullscreen, fullscreenElement } from './replayFullscreen'

// ─── Replay fullscreen state ─────────────────────────────────────────────────
// Wraps native full screen on the hero map (fullscreenchange + Escape handled
// by the browser) and the fixed-overlay fallback (Escape on the document, body
// scroll locked). Leaving full screen always runs `onExit` (pause playback)
// and returns focus to the button or control that opened it.

export interface ReplayFullscreenState {
  mode: FullscreenMode
  active: boolean
  enter: (opener?: HTMLElement | null) => Promise<boolean>
  exit: () => Promise<void>
  toggle: (opener?: HTMLElement | null) => Promise<void>
}

export function useReplayFullscreen(
  targetRef: RefObject<HTMLElement | null>,
  onExit: () => void,
): ReplayFullscreenState {
  const [mode, setMode] = useState<FullscreenMode>('off')
  const modeRef = useRef<FullscreenMode>('off')
  const openerRef = useRef<HTMLElement | null>(null)
  const onExitRef = useRef(onExit)

  useEffect(() => {
    onExitRef.current = onExit
  }, [onExit])

  const setModeBoth = useCallback((next: FullscreenMode) => {
    modeRef.current = next
    setMode(next)
  }, [])

  const restoreFocus = useCallback(() => {
    const opener = openerRef.current
    openerRef.current = null
    if (!opener || !opener.isConnected) return
    const focus = () => { if (opener.isConnected) opener.focus() }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus)
    else focus()
  }, [])

  const finishExit = useCallback(() => {
    if (modeRef.current === 'off') return
    setModeBoth('off')
    restoreFocus()
    onExitRef.current()
  }, [restoreFocus, setModeBoth])

  const enter = useCallback(async (opener?: HTMLElement | null): Promise<boolean> => {
    const element = targetRef.current
    if (!element) return false
    if (modeRef.current === 'fallback') return true
    if (modeRef.current === 'native' && fullscreenElement() === element) return true
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const trigger = opener ?? (active instanceof HTMLElement ? active : null)
    openerRef.current = trigger && trigger !== document.body ? trigger : null
    const enteredNative = await enterNativeFullscreen(element)
    if (enteredNative) {
      setModeBoth('native')
      return true
    }
    // The parent may have unmounted or another transition finished while waiting.
    if (!targetRef.current) return false
    if (modeRef.current !== 'off') return true
    setModeBoth('fallback')
    return true
  }, [targetRef, setModeBoth])

  const exit = useCallback(async (): Promise<void> => {
    const current = modeRef.current
    if (current === 'off') return
    if (current === 'native') {
      await exitNativeFullscreen()
      // If fullscreenchange did not fire (or the browser refused), clean up anyway.
      if (modeRef.current === 'native') finishExit()
      return
    }
    finishExit()
  }, [finishExit])

  const toggle = useCallback(async (opener?: HTMLElement | null): Promise<void> => {
    if (modeRef.current === 'off') await enter(opener)
    else await exit()
  }, [enter, exit])

  // Native full screen can also end via Escape or browser UI.
  useEffect(() => {
    if (typeof document === 'undefined') return
    const onChange = () => {
      if (modeRef.current !== 'native') return
      const element = targetRef.current
      if (element && fullscreenElement() === element) return
      finishExit()
    }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [targetRef, finishExit])

  // CSS-overlay fallback: Escape exits; the page behind cannot scroll.
  useEffect(() => {
    if (mode !== 'fallback' || typeof document === 'undefined') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      void exit()
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = previousOverflow
    }
  }, [mode, exit])

  // Leaving the page cleans up native full screen too.
  useEffect(() => () => {
    if (modeRef.current === 'native') void exitNativeFullscreen()
  }, [])

  return { mode, active: mode !== 'off', enter, exit, toggle }
}
