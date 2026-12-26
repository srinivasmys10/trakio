import { buildRunActivity, defaultActivityTitle, normaliseDetails, validateRunActivity, type RunActivity, type RunActivityDetails } from './activityRecord'
import type { FinishedRecording } from './recorder'
import { buildActivityStream, type ActivityStreamV1 } from './streamCodec'

// ─── Finished recording → saved activity (pure) ──────────────────────────────

export type RecordedRunResult =
  | { ok: true; activity: RunActivity; stream: ActivityStreamV1 | null }
  | { ok: false; reason: string }

/** Whether a finished recording has anything worth saving (time, at least). */
export function canSaveRecording(result: FinishedRecording): boolean {
  return result.processed.summary.elapsedMs >= 1000 && !result.processed.summary.exceedsLimits
}

/** The activity and stream to save for a finished recording, or the reason it can't be saved. */
export function buildRecordedRun(result: FinishedRecording, details: Partial<RunActivityDetails>, nowMs?: number): RecordedRunResult {
  if (!canSaveRecording(result)) {
    return { ok: false, reason: result.processed.summary.exceedsLimits ? 'Runs longer than 200 km or 24 hours can’t be saved.' : 'Nothing was recorded long enough to save.' }
  }
  const normalised = normaliseDetails(details, defaultActivityTitle(result.startedAtWall, result.timezone, result.activityType))
  const activity = buildRunActivity({
    id: result.sessionId,
    activityType: result.activityType,
    startedAtMs: result.startedAtWall,
    timezone: result.timezone,
    processed: result.processed,
    source: 'phone',
    recordingPlatform: result.trace.platform === 'android' || result.trace.platform === 'ios' ? result.trace.platform : 'web',
    title: details.title === undefined ? undefined : normalised.title,
    notes: normalised.notes,
    rpe: normalised.rpe,
    nowMs,
  })
  const problem = validateRunActivity(activity)
  if (problem) return { ok: false, reason: problem }
  const stream = result.processed.points.length >= 2
    ? buildActivityStream(result.trace, result.processed, {
      source: 'phone', platform: result.trace.platform ?? 'web', provider: result.trace.provider ?? 'browser',
    })
    : null
  return { ok: true, activity, stream }
}
