import type { LocationErrorKind, LocationFix, LocationSource, VisibilitySource, WakeLockControl } from '../../../lib/running/recorder'

// ─── Browser implementations of the recorder's platform APIs (PLAN §3.5.5) ──

export type RecordingBlocker = 'insecure' | 'unsupported' | 'desktop'

/**
 * Why this browser can't record, or null when it can. Desktops and laptops
 * locate by Wi-Fi/IP (tens of metres to kilometres), so recording is blocked
 * there; `allowDesktop` (dev builds) lets you test with emulated sensors.
 */
export function recordingBlocker(allowDesktop = Boolean(import.meta.env.DEV)): RecordingBlocker | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'unsupported'
  if (!window.isSecureContext) return 'insecure'
  if (!('geolocation' in navigator)) return 'unsupported'
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  if (!coarse && !allowDesktop) return 'desktop'
  return null
}

function finite(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** One browser position as a recorder fix (missing values left out, never zero). */
export function positionToFix(position: GeolocationPosition): LocationFix {
  const c = position.coords
  const fix: LocationFix = { lat: c.latitude, lon: c.longitude, wallMs: position.timestamp }
  const acc = finite(c.accuracy)
  const speed = finite(c.speed)
  const heading = finite(c.heading)
  const alt = finite(c.altitude)
  const vAcc = finite(c.altitudeAccuracy)
  if (acc !== undefined) fix.accM = acc
  if (speed !== undefined) fix.speedMps = speed
  if (heading !== undefined && speed !== undefined && speed > 0) fix.bearingDeg = heading
  // Browsers report altitude above the WGS84 ellipsoid (W3C Geolocation).
  if (alt !== undefined) fix.altEllipsoidM = alt
  if (vAcc !== undefined) fix.vAccM = vAcc
  return fix
}

export const browserLocation: LocationSource = {
  start: (onFixes, onError) => {
    const errorKind = (code: number): LocationErrorKind => (code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable')
    const id = navigator.geolocation.watchPosition(
      position => onFixes([positionToFix(position)]),
      error => onError(errorKind(error.code)),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  },
}

export function createBrowserWakeLock(): WakeLockControl {
  let sentinel: WakeLockSentinel | null = null
  let wanted = false
  return {
    acquire: (onChange) => {
      wanted = true
      const api = typeof navigator !== 'undefined' ? navigator.wakeLock : undefined
      if (!api) {
        onChange('unsupported')
        return
      }
      if (sentinel && !sentinel.released) {
        onChange('held')
        return
      }
      api.request('screen').then((lock) => {
        if (!wanted) {
          void lock.release()
          return
        }
        sentinel = lock
        onChange('held')
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null
          if (wanted) onChange('released')
        })
      }).catch(() => onChange('denied'))
    },
    release: () => {
      wanted = false
      const lock = sentinel
      sentinel = null
      if (lock && !lock.released) void lock.release().catch(() => undefined)
    },
  }
}

export const browserVisibility: VisibilitySource = {
  isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  subscribe: (listener) => {
    const onChange = () => listener(document.visibilityState === 'hidden')
    // pagehide also fires when the browser freezes or closes the tab.
    const onPageHide = () => listener(true)
    document.addEventListener('visibilitychange', onChange)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onChange)
      window.removeEventListener('pagehide', onPageHide)
    }
  },
}

export function newRecordingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
