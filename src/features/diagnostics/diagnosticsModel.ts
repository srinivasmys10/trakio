import type { DiagnosticsSession } from '../../lib/native/runRecorder'
import type { NativePlatform } from '../../lib/native/platform'

// ─── Field-test diagnostics wording (pure; M6) ───────────────────────────────

/** Why diagnostics aren't available here, or null on Android where they are. */
export function diagnosticsUnavailableMessage(platform: NativePlatform): string | null {
  if (platform === 'android') return null
  return platform === 'ios'
    ? 'Field-test diagnostics are only available in the Android app, not on iPhone.'
    : 'Diagnostics are only available in the Android app.'
}

export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** "Sat 26 Dec, 06:30 · 412 KB", in the device's timezone. */
export function sessionLabel(session: DiagnosticsSession, timeZone?: string): string {
  let when = 'Unknown time'
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(session.startedAtWall))
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value ?? ''
    when = `${get('weekday')} ${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`
  } catch {
    /* keep the fallback */
  }
  return `${when} · ${formatBytes(session.bytes)}`
}
