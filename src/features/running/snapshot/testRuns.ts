import { buildRunActivity, type RunActivity } from '../../../lib/running/activityRecord'
import { syntheticRun } from '../../../lib/running/__fixtures__/syntheticTraces'
import { buildActivityStream, streamToRawTrace } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'

/** A synthetic recorded run with route, heart rate and barometric hills (tests). */
export function sampleRun(km = 3.2, over: Partial<RunActivity> = {}) {
  const { trace } = syntheticRun({ seed: 7, distanceKm: km, heartRateBpm: 150, climbM: 15, baroNoiseM: 0.3 })
  const t = { ...trace, platform: 'android' as const }
  const processed = processTrack(t)
  const activity = {
    ...buildRunActivity({ id: '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f', startedAtMs: Date.parse('2026-12-26T19:30:00Z'), timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android', nowMs: 0 }),
    ...over,
  }
  const stream = buildActivityStream(t, processed, { source: 'phone', platform: 'android', provider: 'fused' })
  return { activity, stream, processed: processTrack(streamToRawTrace(stream)) }
}
