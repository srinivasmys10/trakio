import { Network, type ConnectionStatus } from '@capacitor/network'
import { isNativeApp } from './native/platform'

// ─── Device connectivity ──────────────────────────────────────────────────────
// Browsers expose `navigator.onLine` plus online/offline events. Capacitor
// WebViews are less reliable there, so native shells track connectivity with
// the Capacitor Network plugin and dispatch the same window events. Existing
// sync/cache code therefore keeps its behaviour without knowing the source.

let nativeConnected: boolean | null = null
let monitorPromise: Promise<() => void> | null = null
let monitorToken: symbol | null = null

export function isDeviceOffline(): boolean {
  if (nativeConnected !== null) return !nativeConnected
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export function applyNativeNetworkStatus(status: Pick<ConnectionStatus, 'connected'>): void {
  const wasOffline = isDeviceOffline()
  nativeConnected = status.connected
  const isOffline = isDeviceOffline()
  if (wasOffline === isOffline) return
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new Event(isOffline ? 'offline' : 'online'))
  } catch {
    /* event dispatch is best-effort */
  }
}

/** Registers native network listeners. Web builds keep using browser events. */
export async function startNetworkMonitor(): Promise<() => void> {
  if (!isNativeApp()) return () => {}
  if (monitorPromise) return monitorPromise

  const token = Symbol('network-monitor')
  const start = Promise.resolve().then(async () => {
    let handle: { remove: () => Promise<void> } | null = null
    let stopped = false

    const clearMemo = () => {
      if (monitorToken !== token) return
      monitorToken = null
      monitorPromise = null
    }

    const cleanup = () => {
      stopped = true
      clearMemo()
      const current = handle
      handle = null
      if (current) void current.remove()
    }

    try {
      applyNativeNetworkStatus(await Network.getStatus())
      if (stopped) return () => {}
      handle = await Network.addListener('networkStatusChange', applyNativeNetworkStatus)
      if (stopped) {
        const current = handle
        handle = null
        if (current) void current.remove()
        return () => {}
      }
      return cleanup
    } catch {
      // Allow a later retry after a transient plugin/bridge failure.
      clearMemo()
      return () => {}
    }
  })

  monitorToken = token
  monitorPromise = start
  return start
}

export function resetConnectivityForTests(): void {
  nativeConnected = null
  monitorPromise = null
  monitorToken = null
}
