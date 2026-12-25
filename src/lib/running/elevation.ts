// ─── Elevation gain/loss (pure, incremental) ──────────────────────────────────
// Altitude noise is the main source of inflated climbing. Samples are smoothed
// with a causal moving average, then gain/loss is only counted once the
// smoothed value has moved by more than a hysteresis threshold from the last
// counted level (PLAN.md §3.4.7). Feeding the same samples in the same order
// always gives the same result, so live and saved values agree.

export interface ElevationTracker {
  push: (tMs: number, altitudeM: number) => void
  gainM: () => number
  lossM: () => number
  /** Smoothed altitude at a time (linear interpolation, clamped); null without samples. */
  valueAt: (tMs: number) => number | null
  count: () => number
}

export function createElevationTracker(smoothingSamples: number, hysteresisM: number): ElevationTracker {
  const recent: number[] = []
  let recentSum = 0
  const times: number[] = []
  const smoothed: number[] = []
  let ref: number | null = null
  let gain = 0
  let loss = 0

  const push = (tMs: number, altitudeM: number) => {
    if (!Number.isFinite(tMs) || !Number.isFinite(altitudeM)) return
    if (times.length > 0 && tMs < times[times.length - 1]) return
    recent.push(altitudeM)
    recentSum += altitudeM
    if (recent.length > Math.max(1, smoothingSamples)) recentSum -= recent.shift() ?? 0
    const value = recentSum / recent.length
    times.push(tMs)
    smoothed.push(value)
    if (ref === null) {
      ref = value
      return
    }
    if (value - ref >= hysteresisM) {
      gain += value - ref
      ref = value
    } else if (ref - value >= hysteresisM) {
      loss += ref - value
      ref = value
    }
  }

  const valueAt = (tMs: number) => {
    const n = times.length
    if (n === 0) return null
    if (tMs <= times[0]) return smoothed[0]
    if (tMs >= times[n - 1]) return smoothed[n - 1]
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (times[mid] <= tMs) lo = mid
      else hi = mid
    }
    const span = times[hi] - times[lo]
    if (span <= 0) return smoothed[hi]
    return smoothed[lo] + ((smoothed[hi] - smoothed[lo]) * (tMs - times[lo])) / span
  }

  return {
    push,
    gainM: () => gain,
    lossM: () => loss,
    valueAt,
    count: () => times.length,
  }
}
