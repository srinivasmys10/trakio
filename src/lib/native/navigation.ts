import { App } from '@capacitor/app'
import { currentPlatform, isNativeApp, type NativePlatform } from './platform'

// ─── Native back navigation ───────────────────────────────────────────────────
// Android's back button and predictive-back gesture, plus the iOS edge-swipe
// gesture, should close an open menu/dialog first, then follow app history,
// and only exit/minimise when the user is at the app root.

export type BackResult = 'overlay' | 'navigate' | 'exit' | 'noop'

export interface BackActionDeps {
  hasOverlay: () => boolean
  closeOverlay: () => void
  canNavigateBack: () => boolean
  navigateBack: () => void
  exitApp: () => Promise<void>
  platform: NativePlatform
}

const OVERLAY_SELECTOR = [
  'dialog[open]',
  '[role="alertdialog"]',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[aria-modal="true"]',
].join(',')

export function canNavigateBackInApp(
  historyState: unknown = typeof window !== 'undefined' ? window.history.state : null,
  historyLength: number = typeof window !== 'undefined' ? window.history.length : 0,
): boolean {
  if (historyState && typeof historyState === 'object' && 'idx' in historyState) {
    const idx = (historyState as { idx?: unknown }).idx
    if (typeof idx === 'number') return idx > 0
  }
  return historyLength > 1
}

function findTopOverlay(doc: Document): Element | null {
  const overlays = doc.querySelectorAll(OVERLAY_SELECTOR)
  return overlays.length > 0 ? overlays[overlays.length - 1] : null
}

function hasOpenOverlay(): boolean {
  return typeof document !== 'undefined' && findTopOverlay(document) !== null
}

function dispatchEscape(target: EventTarget): void {
  try {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }))
  } catch {
    /* closing is best-effort */
  }
}

export function closeTopOverlay(doc: Document): void {
  const overlay = findTopOverlay(doc)
  if (!overlay) {
    // Fallback for document-level Escape handlers when no overlay node is found.
    dispatchEscape(doc)
    return
  }

  if (overlay.tagName === 'DIALOG' && overlay.hasAttribute('open')) {
    // Native <dialog> modals close via `cancel`, not a synthetic Escape key, so
    // dispatch the cancel event first and let the app's onCancel handler run.
    const cancel = new Event('cancel', { cancelable: true })
    if (!overlay.dispatchEvent(cancel)) return
    dispatchEscape(overlay)
    if (overlay.hasAttribute('open') && typeof (overlay as HTMLDialogElement).close === 'function') {
      ;(overlay as HTMLDialogElement).close()
    }
    return
  }

  // Menus, pickers, alert dialogs and sheets listen for Escape on the element
  // or on document; dispatching on the overlay bubbles through both.
  dispatchEscape(overlay)
}

function closeOpenOverlay(): void {
  if (typeof document !== 'undefined') closeTopOverlay(document)
}

export async function handleNativeBack(deps: BackActionDeps): Promise<BackResult> {
  if (deps.hasOverlay()) {
    deps.closeOverlay()
    return 'overlay'
  }
  if (deps.canNavigateBack()) {
    deps.navigateBack()
    return 'navigate'
  }
  if (deps.platform === 'android') {
    await deps.exitApp()
    return 'exit'
  }
  return 'noop'
}

let routerNavigateBack: (() => void) | null = null

/** Lets the mounted router handle navigation; before mount, browser history does. */
export function setRouterNavigateBack(navigateBack: (() => void) | null): void {
  routerNavigateBack = navigateBack
}

function navigateBackWithFallback(): void {
  if (routerNavigateBack) {
    routerNavigateBack()
    return
  }
  // React Router (BrowserRouter) updates from popstate, so history.back() is a
  // safe pre-mount fallback and never drops an early back press.
  if (typeof window !== 'undefined' && typeof window.history?.back === 'function') {
    window.history.back()
  }
}

export async function registerNativeBackHandler(): Promise<() => void> {
  if (!isNativeApp()) return () => {}

  const deps: BackActionDeps = {
    hasOverlay: hasOpenOverlay,
    closeOverlay: closeOpenOverlay,
    canNavigateBack: () => canNavigateBackInApp(),
    navigateBack: navigateBackWithFallback,
    exitApp: () => App.exitApp(),
    platform: currentPlatform(),
  }

  let disposed = false
  let gestureHandlerEnabled = false
  const handles: Array<{ remove: () => Promise<void> }> = []

  // Attach the edge listener before enabling the handler. With the config
  // option on, Android 14+ disables Capacitor's default back handler at launch
  // and predictive-back events are dropped until JS has a listener.
  let edgeGestureRegistered = false
  try {
    const handle = await App.addListener('edgeGesture', (event) => {
      if (event.phase !== 'commit') return
      if (currentPlatform() === 'ios' && event.swipeEdge !== 'left') return
      void handleNativeBack(deps)
    })
    if (disposed) void handle.remove()
    else {
      handles.push(handle)
      edgeGestureRegistered = true
    }
  } catch {
    /* keep native defaults if the edge listener cannot register */
  }

  try {
    const handle = await App.addListener('backButton', () => {
      void handleNativeBack(deps)
    })
    if (disposed) void handle.remove()
    else handles.push(handle)
  } catch {
    /* keep native defaults if the back listener cannot register */
  }

  if (disposed) {
    for (const handle of handles) void handle.remove()
    return () => {}
  }

  if (edgeGestureRegistered) {
    try {
      await App.toggleEdgeGestureHandler({ enabled: true })
      gestureHandlerEnabled = true
    } catch {
      /* keep Capacitor's default back button handling */
    }
  }

  if (disposed) {
    for (const handle of handles) void handle.remove()
    if (gestureHandlerEnabled) {
      void App.toggleEdgeGestureHandler({ enabled: false }).catch(() => {})
    }
    return () => {}
  }

  return () => {
    disposed = true
    for (const handle of handles) void handle.remove()
    if (gestureHandlerEnabled) {
      gestureHandlerEnabled = false
      void App.toggleEdgeGestureHandler({ enabled: false }).catch(() => {
        /* the app is tearing down; default handling will return on next launch */
      })
    }
  }
}
