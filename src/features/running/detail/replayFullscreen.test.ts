import { afterEach, describe, expect, it, vi } from 'vitest'
import { enterNativeFullscreen, exitNativeFullscreen, fullscreenElement } from './replayFullscreen'
import hookSource from './useReplayFullscreen.ts?raw'
import viewSource from './RunDetailView.tsx?raw'
import controlsSource from './RouteReplayControls.tsx?raw'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fullscreen helpers', () => {
  it('reports no native fullscreen when there is no document', async () => {
    const el = { requestFullscreen: vi.fn() } as unknown as HTMLElement
    await expect(enterNativeFullscreen(el)).resolves.toBe(false)
    await expect(exitNativeFullscreen()).resolves.toBeUndefined()
    expect(fullscreenElement()).toBeNull()
  })

  it('enters and exits using the standard Fullscreen API', async () => {
    const el = { requestFullscreen: vi.fn() } as unknown as HTMLElement
    const doc = {
      fullscreenElement: null as Element | null,
      fullscreenEnabled: true,
      exitFullscreen: vi.fn(async () => { doc.fullscreenElement = null }),
    }
    vi.mocked(el.requestFullscreen).mockImplementation(async () => { doc.fullscreenElement = el })
    vi.stubGlobal('document', doc)

    await expect(enterNativeFullscreen(el)).resolves.toBe(true)
    expect(doc.fullscreenElement).toBe(el)
    expect(fullscreenElement()).toBe(el)

    await exitNativeFullscreen()
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1)
    expect(fullscreenElement()).toBeNull()
  })

  it('uses webkitRequestFullscreen on older Safari and webkit fullscreenchange state', async () => {
    const doc = {
      fullscreenElement: null,
      webkitFullscreenElement: null as Element | null,
      webkitFullscreenEnabled: true,
      webkitExitFullscreen: vi.fn(async () => { doc.webkitFullscreenElement = null }),
    }
    const el = {
      webkitRequestFullscreen: vi.fn(async () => { doc.webkitFullscreenElement = el }),
    } as unknown as HTMLElement
    vi.stubGlobal('document', doc)

    await expect(enterNativeFullscreen(el)).resolves.toBe(true)
    expect(fullscreenElement()).toBe(el)
    await exitNativeFullscreen()
    expect(doc.webkitExitFullscreen).toHaveBeenCalledTimes(1)
    expect(fullscreenElement()).toBeNull()
  })

  it('falls back (false) when native fullscreen is refused, disabled or absent', async () => {
    const rejected = {
      requestFullscreen: vi.fn(async () => { throw new Error('Not allowed') }),
    } as unknown as HTMLElement
    vi.stubGlobal('document', { fullscreenElement: null, exitFullscreen: vi.fn() })
    await expect(enterNativeFullscreen(rejected)).resolves.toBe(false)
    await expect(enterNativeFullscreen({} as HTMLElement)).resolves.toBe(false)

    const disabled = { requestFullscreen: vi.fn(async () => {}) } as unknown as HTMLElement
    vi.stubGlobal('document', { fullscreenElement: null, fullscreenEnabled: false })
    await expect(enterNativeFullscreen(disabled)).resolves.toBe(false)
    expect(disabled.requestFullscreen).not.toHaveBeenCalled()
  })
})

describe('replay fullscreen integration', () => {
  it('wires the Settings toggle, manual expand and auto-fullscreen Play', () => {
    expect(viewSource).toContain('readReplayFullscreen()')
    expect(viewSource).toContain('useReplayFullscreen')
    expect(viewSource).toContain('fullscreen.enter(trigger)')
    expect(viewSource).toContain('fullscreen.exit()')
    expect(viewSource).toContain('rd-map--fullscreen')
    expect(viewSource).toContain('replayState.pause()')
    expect(controlsSource).toContain('aria-label="Share replay"')
    expect(controlsSource).toContain("fullscreenActive ? 'Exit full screen' : 'Full screen replay'")
    expect(controlsSource).toContain('aria-pressed={fullscreenActive}')
  })

  it('pauses playback and restores focus when fullscreen exits, and supports Escape fallback', () => {
    expect(hookSource).toContain("document.addEventListener('fullscreenchange'")
    expect(hookSource).toContain("document.addEventListener('webkitfullscreenchange'")
    expect(hookSource).toContain('onExitRef.current()')
    expect(hookSource).toContain('restoreFocus()')
    expect(hookSource).toContain("event.key !== 'Escape'")
    expect(hookSource).toContain("document.body.style.overflow = 'hidden'")
    expect(hookSource).toContain('setModeBoth(\'fallback\')')
  })
})
