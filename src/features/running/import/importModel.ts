import { deviceTimezone, type RunActivity } from '../../../lib/running/activityRecord'
import type { DuplicateMatch } from '../../../lib/running/files/importRun'
import { formatDistanceKm, formatRunDateTime } from '../detail/runDetailModel'

// ─── Import preview wording (pure) ────────────────────────────────────────────

const FORMAT_NAMES = { gpx: 'GPX', tcx: 'TCX', fit: 'FIT', health_connect: 'Google Health' } as const

export function formatName(format: keyof typeof FORMAT_NAMES): string {
  return FORMAT_NAMES[format]
}

export interface DuplicateNotice {
  text: string
  /** Same file: saving would only create a duplicate (the server refuses it too). */
  blocksSave: boolean
}

export function duplicateNotice(match: DuplicateMatch | null, timezone: string = deviceTimezone()): DuplicateNotice | null {
  if (!match) return null
  if (match.kind === 'same_file') {
    return { text: `You’ve already imported this file as “${match.run.title}”.`, blocksSave: true }
  }
  const when = formatRunDateTime(match.run.startedAt, timezone)
  return {
    text: `This looks like “${match.run.title}” (${formatDistanceKm(match.run.distanceM)}, ${when}), which is already in Trakio. Import it anyway only if it’s a different run.`,
    blocksSave: false,
  }
}

/** One line for the toast after saving. */
export function importedSummary(activity: RunActivity): string {
  return `${activity.title} · ${formatDistanceKm(activity.distanceM)}`
}
