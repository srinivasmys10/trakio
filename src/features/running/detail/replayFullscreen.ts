// ─── Fullscreen helpers (native API + CSS fallback) ──────────────────────────
// Native Fullscreen API where the browser supports it on a plain element
// (desktop, Android Chrome/WebView), with a fixed-overlay CSS fallback for iOS
// Safari and WebViews that only allow video elements to go full screen.

export type FullscreenMode = 'off' | 'native' | 'fallback'

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
  webkitFullscreenEnabled?: boolean
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

function currentDocument(): WebkitDocument | null {
  return typeof document === 'undefined' ? null : (document as WebkitDocument)
}

/** The element the browser currently has in full screen, if any. */
export function fullscreenElement(): Element | null {
  const doc = currentDocument()
  if (!doc) return null
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

/**
 * Asks the browser to make `element` full screen. Resolves true when the
 * browser really entered full screen on that element; false when the API is
 * missing, refused (e.g. not a user gesture) or didn't take effect, so the
 * caller can use the fixed-overlay fallback.
 */
export async function enterNativeFullscreen(element: HTMLElement): Promise<boolean> {
  const doc = currentDocument()
  if (!doc) return false
  if (doc.fullscreenEnabled === false || doc.webkitFullscreenEnabled === false) return false
  const webkit = element as WebkitElement
  try {
    if (typeof element.requestFullscreen === 'function') {
      await element.requestFullscreen()
    } else if (typeof webkit.webkitRequestFullscreen === 'function') {
      await webkit.webkitRequestFullscreen()
    } else {
      return false
    }
  } catch {
    return false
  }
  return fullscreenElement() === element
}

/** Leaves native full screen if it is active. Never throws. */
export async function exitNativeFullscreen(): Promise<void> {
  const doc = currentDocument()
  if (!doc) return
  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen()
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen()
    }
  } catch {
    /* already left full screen */
  }
}
