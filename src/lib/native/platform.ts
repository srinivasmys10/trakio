import { Capacitor } from '@capacitor/core'

// ─── Native platform helpers ──────────────────────────────────────────────────
// Keep runtime platform checks in one place so web/PWA behaviour and the
// Capacitor Android/iOS shell can diverge deliberately without scattering
// `Capacitor.isNativePlatform()` calls through the UI.

export type NativePlatform = 'ios' | 'android' | 'web'

export interface ServiceWorkerEnvironment {
  isProd?: boolean
  isNative?: boolean
  hasServiceWorker?: boolean
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function currentPlatform(): NativePlatform {
  try {
    const platform = Capacitor.getPlatform()
    if (platform === 'ios' || platform === 'android') return platform
  } catch {
    /* fall through to web */
  }
  return 'web'
}

/**
 * The generated service worker caches the web app shell for browsers. Native
 * apps already bundle the shell locally and WebView service-worker support is
 * inconsistent (especially with custom schemes), so registration must be
 * skipped there. The pure environment argument keeps this easy to test.
 */
export function shouldRegisterServiceWorker(env: ServiceWorkerEnvironment = {}): boolean {
  const isProd = env.isProd ?? Boolean(import.meta.env.PROD)
  const isNative = env.isNative ?? isNativeApp()
  const hasServiceWorker = env.hasServiceWorker
    ?? (typeof navigator !== 'undefined' && 'serviceWorker' in navigator)
  return isProd && hasServiceWorker && !isNative
}
