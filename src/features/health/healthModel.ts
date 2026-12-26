import type { HcStatus } from '../../lib/native/healthConnect'
import { canRead, canWrite, READ_PERMISSIONS, WRITE_PERMISSIONS, type HealthLink, type ImportSummary } from '../../lib/health/healthSync'

// ─── Google Health screen wording (pure) ─────────────────────────────────────

const PERMISSION_LABELS: Record<string, string> = {
  exercise_write: 'exercise', route_write: 'routes', distance_write: 'distance', speed_write: 'pace',
  heart_rate_write: 'heart rate', elevation_write: 'elevation',
  exercise_read: 'exercise', route_read: 'routes', distance_read: 'distance', speed_read: 'pace',
  heart_rate_read: 'heart rate', elevation_read: 'elevation', calories_read: 'calories', cadence_read: 'cadence',
}

export function availabilityText(status: HcStatus | null): { title: string; body: string; action: 'connect' | 'update' | null } {
  if (!status || status.availability === 'unavailable') {
    return { title: 'Health Connect isn’t available', body: 'This phone doesn’t have Health Connect (it’s built into Android 14 and later, and available from Google Play for Android 9–13).', action: null }
  }
  if (status.availability === 'update_required') {
    return { title: 'Update Health Connect', body: 'Health Connect needs an update from Google Play before Trakio can use it.', action: 'update' }
  }
  const hasWrite = status.granted.includes('exercise_write')
  const hasRead = status.granted.includes('exercise_read')
  if (!hasWrite && !hasRead) return { title: 'Not connected', body: 'Connect to send your Trakio runs to Google Health and bring in runs from your watch or other apps.', action: 'connect' }
  const fullWrite = canWrite(status)
  const fullRead = canRead(status)
  const clauses = [
    fullWrite ? 'save runs' : hasWrite ? 'save some run data' : null,
    fullRead ? 'read runs from other apps' : hasRead ? 'read some run data' : null,
  ].filter(Boolean)
  const notes: string[] = []
  if (hasWrite && !fullWrite) {
    const missing = WRITE_PERMISSIONS.filter(p => !status.granted.includes(p)).map(p => PERMISSION_LABELS[p] ?? p)
    notes.push(`saving is missing permission for ${missing.join(', ')}`)
  }
  if (hasRead && !fullRead) {
    const missing = READ_PERMISSIONS.filter(p => !status.granted.includes(p)).map(p => PERMISSION_LABELS[p] ?? p)
    notes.push(`reading is missing permission for ${missing.join(', ')}`)
  }
  const body = `Trakio can ${clauses.join(' and ')}.${notes.length ? ` Note: ${notes.join('; ')}.` : ''}`
  return { title: 'Connected', body, action: 'connect' }
}

export function importSummaryText(s: ImportSummary): string {
  if (s.imported === 0 && s.alreadyImported === 0 && s.duplicates === 0 && s.failed === 0) return 'No new runs in the last 30 days.'
  const parts: string[] = []
  parts.push(`${s.imported} run${s.imported === 1 ? '' : 's'} imported`)
  if (s.withoutRoute) parts.push(`${s.withoutRoute} without a route`)
  if (s.alreadyImported) parts.push(`${s.alreadyImported} already in Trakio`)
  if (s.duplicates) parts.push(`${s.duplicates} skipped as the same run from another source`)
  if (s.failed) parts.push(`${s.failed} couldn’t be read`)
  if (s.truncated) parts.push('more runs are available than could be checked this time')
  return `${parts.join(', ')}.`
}

/** The run detail page's one-line status, or null when there's nothing to say. */
export function linkText(link: HealthLink | null): string | null {
  if (!link) return null
  if (link.status === 'synced') return 'Saved to Google Health'
  if (link.status === 'pending_delete') return 'Removing from Google Health…'
  if (link.problem === 'permission') return 'Not sent to Google Health: allow Trakio to save runs and their data in Health Connect.'
  if (link.problem === 'stream_needed') return 'Waiting to send to Google Health until the route is on this phone.'
  if (link.problem === 'error') return 'Couldn’t send to Google Health yet; Trakio will try again.'
  return 'Sending to Google Health…'
}
