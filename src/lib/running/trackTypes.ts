// ─── GPS track engine types ───────────────────────────────────────────────────
// Shared by recorders (web, Android, iOS), importers (GPX/TCX/FIT, Health
// Connect), the processing engine and the stream codec. All times are
// milliseconds from the start of the recording on a monotonic clock
// (PLAN.md §3.3); the wall-clock start instant is stored once, elsewhere.

/** One location sample as a recorder or importer delivers it. Missing values are omitted, never zero. */
export interface RawFix {
  tMs: number
  /** Wall-clock time of the fix, for export timestamps only. */
  wallMs?: number
  lat: number
  lon: number
  /** Reported horizontal accuracy (68% radius) in metres. */
  accM?: number
  /** GPS (Doppler) speed. */
  speedMps?: number
  speedAccMps?: number
  bearingDeg?: number
  /** Altitude above mean sea level. */
  altMslM?: number
  /** Altitude above the WGS84 ellipsoid, when sea-level altitude is unavailable. */
  altEllipsoidM?: number
  vAccM?: number
  /** Android mock-location flag. */
  mock?: boolean
  /** The recording device's own cumulative distance at this fix (FIT/TCX imports). */
  deviceDistanceM?: number
}

export interface TimedValue {
  tMs: number
  value: number
}

export type PauseKind = 'manual' | 'auto'

export interface PauseInterval {
  startMs: number
  endMs: number
  kind: PauseKind
}

export interface ManualPause {
  startMs: number
  endMs: number
}

/**
 * Why there are no accepted fixes for a period:
 * acquiring – before the first usable fix; signal – GPS lost;
 * hidden_tab – browser page hidden / screen locked; process_killed – app killed.
 */
export type GapReason = 'acquiring' | 'signal' | 'hidden_tab' | 'process_killed'

export interface GapInterval {
  startMs: number
  endMs: number
  reason: GapReason
}

/** An interruption the recorder knows about; used to label gaps. */
export interface KnownInterruption {
  startMs: number
  endMs: number
  reason: 'hidden_tab' | 'process_killed'
}

export type TrackPlatform = 'android' | 'ios' | 'web' | 'import'
export type LocationProvider = 'fused' | 'gps' | 'browser' | 'corelocation' | 'import'

/** Everything a recording or import produced, before processing. */
export interface RawTrace {
  fixes: RawFix[]
  /** Barometric altitude relative to the first sample. */
  baroRelAltM?: TimedValue[]
  heartRateBpm?: TimedValue[]
  cadenceSpm?: TimedValue[]
  manualPauses?: ManualPause[]
  interruptions?: KnownInterruption[]
  /** When the user finished; defaults to the last fix. */
  endMs?: number
  platform?: TrackPlatform
  provider?: LocationProvider
}

export type FixVerdict =
  | 'accepted'
  | 'accepted_low_quality'
  | 'pending'
  | 'paused'
  | 'invalid'
  | 'time'
  | 'mock'
  | 'accuracy'
  | 'jump'

/** An accepted fix after processing. */
export interface TrackPoint {
  tMs: number
  wallMs?: number
  /** As reported (drawn on the map, stored in the stream). */
  lat: number
  lon: number
  /** Smoothed position used for distance. */
  smoothLat: number
  smoothLon: number
  accM: number
  speedMps?: number
  altMslM?: number
  altEllipsoidM?: number
  deviceDistanceM?: number
  segment: number
  /** Cumulative distance when this fix was processed. */
  distanceM: number
  lowQuality: boolean
}

export interface TrackSplit {
  /** 1-based. */
  index: number
  startMs: number
  endMs: number
  distanceM: number
  elapsedMs: number
  movingMs: number
  /** Moving time per km; null when the split has no distance or no moving time. */
  paceSPerKm: number | null
  elevationDeltaM: number | null
  avgHeartRateBpm: number | null
  avgCadenceSpm: number | null
  isPartial: boolean
}

export interface RejectCounts {
  invalid: number
  time: number
  mock: number
  accuracy: number
  jump: number
}

export interface GpsQualitySummary {
  acceptedFixes: number
  lowQualityFixes: number
  rejected: RejectCounts
  medianAccuracyM: number | null
  p90AccuracyM: number | null
  gapCount: number
  /** Gap time excluding the initial "acquiring" period. */
  gapMs: number
  /** Share (0–1) of accepted fixes that carried GPS speed. */
  speedCoverage: number
}

export interface RouteBounds {
  minLat: number
  minLon: number
  maxLat: number
  maxLon: number
}

export type ElevationSource = 'baro' | 'gps'

export interface TrackSummary {
  elapsedMs: number
  movingMs: number
  distanceM: number
  avgPaceSPerKm: number | null
  bestSplitPaceSPerKm: number | null
  elevationGainM: number | null
  elevationLossM: number | null
  elevationSource: ElevationSource | null
  avgHeartRateBpm: number | null
  maxHeartRateBpm: number | null
  avgCadenceSpm: number | null
  hasRoute: boolean
  routeBounds: RouteBounds | null
  gps: GpsQualitySummary
  /** Longer than `free_runs` allows (200 km / 24 h); saving must refuse it. */
  exceedsLimits: boolean
}

export interface ProcessedTrack {
  engineVersion: number
  points: TrackPoint[]
  splits: TrackSplit[]
  pauses: PauseInterval[]
  gaps: GapInterval[]
  summary: TrackSummary
}

export type GpsSignal = 'searching' | 'weak' | 'ready' | 'lost'

/** What the recorder screen shows while a run is in progress. */
export interface LiveTrackState {
  elapsedMs: number
  movingMs: number
  distanceM: number
  avgPaceSPerKm: number | null
  currentPaceSPerKm: number | null
  signal: GpsSignal
  lastAccuracyM: number | null
  paused: boolean
  autoPaused: boolean
  completedSplits: TrackSplit[]
  /** The split in progress (partial); null before any distance. */
  currentSplit: TrackSplit | null
  elevationGainM: number | null
}
