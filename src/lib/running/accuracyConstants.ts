// ─── GPS track engine constants ───────────────────────────────────────────────
// Every threshold from PLAN.md §3.4 / §3.5 lives here so recording, import,
// detail, export and snapshot all use one set of rules. Defaults are starting
// points tuned on synthetic noisy traces (loops and a 400 m track; see
// replay.test.ts): longer chords and more smoothing cut GPS-noise inflation but
// cut corners on tight bends, so 1.5 × accuracy chords with 3-point smoothing
// balance the two. M0 spike traces (S2/S3) and M6 field runs tune them. Changing a value that alters stored results (distance,
// moving time, splits, elevation) means bumping TRACK_ENGINE_VERSION.
//
// Note: this folder sits next to `src/lib/running.ts`. Do not add an
// `index.ts` here, or `import … from '../lib/running'` would change meaning.

/** Recorded in each stream's `meta.engineVersion`. */
export const TRACK_ENGINE_VERSION = 1

export interface TrackEngineConfig {
  // Fix acceptance (§3.5.2)
  /** Fixes reporting worse horizontal accuracy than this are rejected. */
  maxAcceptedAccuracyM: number
  /** …unless nothing better has arrived for `lowQualityAfterMs`; then fixes up to this are kept, flagged low quality. */
  lowQualityAccuracyM: number
  lowQualityAfterMs: number
  /** Accuracy assumed when a source reports none (e.g. imported GPX). */
  assumedAccuracyM: number
  /** A jump implying more than this (after subtracting both fixes' accuracy) is held as a suspected outlier. */
  maxRunSpeedMps: number
  /** Consecutive consistent fixes that confirm a suspected jump as a real relocation. */
  jumpConfirmFixes: number
  /** No accepted fix for longer than this starts a new segment; nothing is counted across it. */
  gapMs: number

  // Distance (§3.4.2, §3.4.7)
  /** Causal, accuracy-weighted average over this many accepted fixes. 1 disables smoothing. */
  smoothingWindow: number
  /** GPS (Doppler) speed at or above this counts as moving. */
  movingSpeedMps: number
  /** Same, when speed has to be derived from positions (most browsers). */
  derivedMovingSpeedMps: number
  derivedSpeedWindowMs: number
  derivedSpeedMinSpanMs: number
  /** Smallest distance step ever added. */
  minStepM: number
  /** While moving, distance is added in chords of at least `factor × accuracy`. */
  movingChordAccuracyFactor: number
  /** While stopped, displacement must exceed `factor × (anchor accuracy + fix accuracy)` to count. */
  stationaryAccuracyFactor: number
  /**
   * Count distance from the device's own cumulative distance on each fix
   * (FIT/TCX imports) instead of from positions, when present.
   */
  useDeviceDistance: boolean

  // Splits
  splitDistanceM: number
  /** A final partial split shorter than this is dropped as rounding noise. */
  minPartialSplitM: number

  // Auto-pause (§3.4.5)
  autoPauseEnabled: boolean
  autoPauseSpeedMps: number
  autoPauseAfterMs: number
  autoResumeSpeedMps: number
  autoResumeFixes: number

  // Live pace (§3.4.3)
  /** Window for averaging GPS speed into current pace. */
  currentPaceWindowMs: number
  /** Window for position-derived current pace when GPS speed is missing. */
  derivedPaceWindowMs: number
  /** Below this speed current pace is shown as unavailable rather than e.g. 40:00/km. */
  minPaceSpeedMps: number

  // Elevation (§3.4.7)
  gpsElevationSmoothingSamples: number
  gpsElevationHysteresisM: number
  baroElevationSmoothingSamples: number
  baroElevationHysteresisM: number

  // GPS status chip (§2.2)
  gpsReadyAccuracyM: number
  gpsReadyFixes: number
  gpsWeakAccuracyM: number

  // Approximate / desktop location detection (§3.5.3)
  approximateAccuracyM: number
  approximateBestAccuracyM: number
  approximateAfterMs: number

  // Limits shared with `free_runs` (distance_m ≤ 200 km, duration_s ≤ 24 h)
  maxDistanceM: number
  maxDurationMs: number
}

export const DEFAULT_TRACK_CONFIG: TrackEngineConfig = {
  maxAcceptedAccuracyM: 30,
  lowQualityAccuracyM: 50,
  lowQualityAfterMs: 20_000,
  assumedAccuracyM: 5,
  maxRunSpeedMps: 12,
  jumpConfirmFixes: 2,
  gapMs: 10_000,

  smoothingWindow: 3,
  movingSpeedMps: 0.7,
  derivedMovingSpeedMps: 1.5,
  derivedSpeedWindowMs: 15_000,
  derivedSpeedMinSpanMs: 7_500,
  minStepM: 4,
  movingChordAccuracyFactor: 1.5,
  stationaryAccuracyFactor: 1.5,
  useDeviceDistance: false,

  splitDistanceM: 1000,
  minPartialSplitM: 1,

  autoPauseEnabled: true,
  autoPauseSpeedMps: 0.5,
  autoPauseAfterMs: 5_000,
  autoResumeSpeedMps: 1.0,
  autoResumeFixes: 2,

  currentPaceWindowMs: 12_000,
  derivedPaceWindowMs: 20_000,
  minPaceSpeedMps: 0.5,

  gpsElevationSmoothingSamples: 10,
  gpsElevationHysteresisM: 3,
  baroElevationSmoothingSamples: 5,
  baroElevationHysteresisM: 1,

  gpsReadyAccuracyM: 20,
  gpsReadyFixes: 3,
  gpsWeakAccuracyM: 50,

  approximateAccuracyM: 1000,
  approximateBestAccuracyM: 100,
  approximateAfterMs: 60_000,

  maxDistanceM: 200_000,
  maxDurationMs: 86_400_000,
}

/**
 * Imported tracks (GPX/TCX/FIT, platform 'import') come from other watches
 * and apps. `processTrack` applies these automatically for `platform:
 * 'import'` traces, so a saved import re-processes to the same numbers:
 * - the device's own cumulative distance is used where the file has it
 *   (FIT records, TCX trackpoints), so imports match the watch;
 * - only silences over 2 minutes count as lost signal (watches record a
 *   point every 1–30 s with "smart recording");
 * - without device distance, dense tracks (median interval ≤ 1.5 s, i.e.
 *   phone recordings with raw jitter) keep the phone filters, while sparse
 *   tracks (already filtered by the watch) add the straight-line distance
 *   between points with no smoothing or jitter thresholds, which would
 *   otherwise cut corners and under-count by ~5%.
 * Jump rejection, auto-pause, splits and elevation are unchanged.
 */
export const IMPORT_TRACK_OVERRIDES: Partial<TrackEngineConfig> = {
  gapMs: 120_000,
  useDeviceDistance: true,
}

export const SPARSE_IMPORT_INTERVAL_MS = 1500

export const SPARSE_IMPORT_OVERRIDES: Partial<TrackEngineConfig> = {
  smoothingWindow: 1,
  minStepM: 0,
  movingChordAccuracyFactor: 0,
  stationaryAccuracyFactor: 0,
}

/** Defaults with selected overrides (tests, tuning, user auto-pause choice). */
export function trackConfig(overrides: Partial<TrackEngineConfig> = {}): TrackEngineConfig {
  return { ...DEFAULT_TRACK_CONFIG, ...overrides }
}
