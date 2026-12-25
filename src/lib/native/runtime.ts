import { App } from '@capacitor/app'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { Keyboard, KeyboardStyle } from '@capacitor/keyboard'
import { SplashScreen } from '@capacitor/splash-screen'
import { startNetworkMonitor } from '../connectivity'
import { syncWhenForeground } from '../offline/sync'
import { currentPlatform, isNativeApp } from './platform'

// ─── Native shell runtime ─────────────────────────────────────────────────────
// Wires safe-area/theme chrome, splash screen, app-resume sync and native
// connectivity into the existing web app. Everything is a no-op in browsers so
// the Netlify/PWA build keeps working exactly as before.

export type BackgroundTone = 'light' | 'dark'

function normalizeHex(color: string | null | undefined): string | null {
  const value = color?.trim()
  if (!value) return null
  const short = /^#([0-9a-f]{3})$/i.exec(value)
  if (short) {
    return `#${short[1].split('').map(ch => ch + ch).join('')}`
  }
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

/** Chooses light/dark chrome from the current theme-color, then `data-theme`. */
export function backgroundTone(
  color: string | null | undefined,
  dataTheme?: string | null,
): BackgroundTone {
  const hex = normalizeHex(color)
  if (hex) return relativeLuminance(hex) > 0.45 ? 'light' : 'dark'
  return dataTheme === 'light' ? 'light' : 'dark'
}

export function statusBarStyleForTone(tone: BackgroundTone): SystemBarsStyle {
  // Capacitor's naming describes the text colour: Light = dark text on a
  // light background, Dark = light text on a dark background.
  return tone === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark
}

export function keyboardStyleForTone(tone: BackgroundTone): KeyboardStyle {
  return tone === 'light' ? KeyboardStyle.Light : KeyboardStyle.Dark
}

export async function applyNativeChrome(): Promise<void> {
  if (!isNativeApp() || typeof document === 'undefined') return
  const metaColor = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null
  const tone = backgroundTone(metaColor, document.documentElement.getAttribute('data-theme'))

  // SystemBars handles both status and navigation bar icon tone and works with
  // Android's edge-to-edge model; the page background provides the bar colour.
  try {
    await SystemBars.setStyle({ style: statusBarStyleForTone(tone) })
  } catch { /* plugin unavailable */ }
  if (currentPlatform() === 'ios') {
    try {
      await Keyboard.setStyle({ style: keyboardStyleForTone(tone) })
    } catch { /* plugin unavailable */ }
  }
}

const NETWORK_STATUS_READY_TIMEOUT_MS = 500

export interface NativeRuntime {
  /** Resolves once the native connectivity status is known, or after a short bound. */
  ready: Promise<void>
  dispose: () => void
}

export function startNativeRuntime(): NativeRuntime {
  if (!isNativeApp() || typeof document === 'undefined') {
    return { ready: Promise.resolve(), dispose: () => {} }
  }

  let disposed = false
  let stopNetwork: (() => void) | null = null
  let stopStateListener: (() => void) | null = null
  let frame: number | null = null

  let readySettled = false
  let resolveReady!: () => void
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  let readyTimer: ReturnType<typeof setTimeout> | null = null
  const settleReady = () => {
    if (readySettled) return
    readySettled = true
    if (readyTimer !== null) {
      clearTimeout(readyTimer)
      readyTimer = null
    }
    resolveReady()
  }
  if (typeof setTimeout === 'function') {
    readyTimer = setTimeout(settleReady, NETWORK_STATUS_READY_TIMEOUT_MS)
  } else {
    settleReady()
  }

  const scheduleChrome = () => {
    if (disposed || frame !== null) return
    if (typeof requestAnimationFrame !== 'function') {
      void applyNativeChrome()
      return
    }
    frame = requestAnimationFrame(() => {
      frame = null
      void applyNativeChrome()
    })
  }

  const observer = new MutationObserver(scheduleChrome)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-mode'],
  })
  observer.observe(document.head, {
    attributes: true,
    subtree: true,
    attributeFilter: ['content'],
  })
  void applyNativeChrome()

  void startNetworkMonitor()
    .then((stop) => {
      if (disposed) stop()
      else stopNetwork = stop
    })
    .catch(() => { /* keep navigator fallback */ })
    .finally(settleReady)

  void App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) return
    void applyNativeChrome()
    syncWhenForeground()
  }).then((handle) => {
    if (disposed) void handle.remove()
    else stopStateListener = () => { void handle.remove() }
  }).catch(() => { /* plugin unavailable */ })

  return {
    ready,
    dispose: () => {
      if (disposed) return
      disposed = true
      settleReady()
      observer.disconnect()
      if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      stopNetwork?.()
      stopNetwork = null
      stopStateListener?.()
      stopStateListener = null
    },
  }
}

/** Hides the launch splash once React has committed its first screen. */
export function hideNativeSplash(): void {
  if (!isNativeApp() || typeof requestAnimationFrame !== 'function') return
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      void SplashScreen.hide({ fadeOutDuration: 150 }).catch(() => { /* auto-hide fallback */ })
    })
  })
}
