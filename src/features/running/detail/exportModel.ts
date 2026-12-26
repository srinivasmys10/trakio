import type { RunActivity } from '../../../lib/running/activityRecord'
import type { ExportFormat } from '../../../lib/running/files/exportRun'

// ─── Which export formats a run can offer (pure) ─────────────────────────────

export type StreamStatus = 'loading' | 'ready' | 'none' | 'unavailable'

export interface ExportOption {
  format: ExportFormat
  label: string
  description: string
  enabled: boolean
  /** Why it is disabled, shown under the option. */
  reason: string | null
}

export function exportOptions(activity: RunActivity, stream: StreamStatus): ExportOption[] {
  // A run with a route needs its stream; exporting without it would silently drop the route.
  const needsStream = activity.hasRoute || activity.avgHeartRateBpm !== null || activity.avgCadenceSpm !== null
  const streamProblem = needsStream && stream === 'loading'
    ? 'Loading the run’s data…'
    : needsStream && stream === 'unavailable'
      ? 'The route and sensor data aren’t on this device. Connect to the internet and open the run again.'
      : null
  return [
    {
      format: 'tcx',
      label: 'TCX',
      description: 'Best for Strava, Garmin Connect and TrainingPeaks: route, laps, heart rate and cadence.',
      enabled: streamProblem === null,
      reason: streamProblem,
    },
    {
      format: 'gpx',
      label: 'GPX',
      description: 'The route with times, elevation and heart rate. Opens in almost any map or fitness app.',
      enabled: activity.hasRoute && streamProblem === null,
      reason: !activity.hasRoute ? 'This run has no GPS route, so there’s nothing to put in a GPX file.' : streamProblem,
    },
  ]
}

export function defaultExportFormat(options: readonly ExportOption[]): ExportFormat | null {
  return options.find(o => o.enabled)?.format ?? null
}

/** Keeps the chosen format when it is still enabled, otherwise falls back to the default. */
export function resolveExportFormat(format: ExportFormat | null, options: readonly ExportOption[]): ExportFormat | null {
  return format !== null && options.some(o => o.format === format && o.enabled) ? format : defaultExportFormat(options)
}
