import { describe, expect, it } from 'vitest'
import { parseSpikeTrace } from './spikeTrace'
import { processTrack } from './trackProcessing'
import { syntheticRun, syntheticTrackRun } from './__fixtures__/syntheticTraces'
import type { SyntheticOptions, SyntheticTrace, TrackRunOptions } from './__fixtures__/syntheticTraces'

// ─── Accuracy replay harness (PLAN.md §3.5.6, milestone M1) ──────────────────
// 1. Synthetic runs over many noise seeds must meet the distance targets.
// 2. Every real recording in __fixtures__/*.jsonl with a matching
//    *.expect.json is replayed and checked against its measured reference.
//    See __fixtures__/README.md for how to add one from an M0/M6 field run.

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

interface Scenario {
  name: string
  run: (seed: number) => SyntheticTrace
  /** Allowed |error| in % against the distance the runner could be measured over. */
  tolerancePct: number
}

const ANDROID: SyntheticOptions = { gpsSpeed: true, accuracyM: 5, noiseM: 3 }
const WEB: SyntheticOptions = { gpsSpeed: false, accuracyM: 8, noiseM: 5 }

const ANDROID_TRACK: TrackRunOptions = { gpsSpeed: true, accuracyM: 5, noiseM: 3 }
const WEB_TRACK: TrackRunOptions = { gpsSpeed: false, accuracyM: 8, noiseM: 5 }

const loop = (name: string, options: SyntheticOptions, tolerancePct: number): Scenario => ({
  name, tolerancePct, run: seed => syntheticRun({ ...options, seed }),
})
const track = (name: string, options: TrackRunOptions, tolerancePct: number): Scenario => ({
  name, tolerancePct, run: seed => syntheticTrackRun({ ...options, seed }),
})

const SCENARIOS: Scenario[] = [
  loop('Android 5 km at 3 m/s', { ...ANDROID, distanceKm: 5, speedMps: 3 }, 2),
  loop('Android 10 km at 2.5 m/s', { ...ANDROID, distanceKm: 10, speedMps: 2.5 }, 2),
  loop('Android 4 km at 4.5 m/s', { ...ANDROID, distanceKm: 4, speedMps: 4.5 }, 2),
  loop('Android 5 km with three traffic lights', { ...ANDROID, distanceKm: 5, stops: [{ fromS: 300, toS: 360 }, { fromS: 900, toS: 990 }, { fromS: 1300, toS: 1345 }] }, 2),
  track('Android 400 m track, 10 laps at 3.5 m/s', { ...ANDROID_TRACK, speedMps: 3.5 }, 2),
  track('Android 400 m track, 10 laps at 5 m/s', { ...ANDROID_TRACK, speedMps: 5 }, 2),
  loop('Web 5 km at 3 m/s', { ...WEB, distanceKm: 5, speedMps: 3 }, 3),
  loop('Web 3 km at 2.2 m/s', { ...WEB, distanceKm: 3, speedMps: 2.2 }, 3),
  loop('Web 5 km with two stops', { ...WEB, distanceKm: 5, stops: [{ fromS: 300, toS: 360 }, { fromS: 900, toS: 990 }] }, 3),
  loop('Web 5 km with a 100 s hidden tab', { ...WEB, distanceKm: 5, hidden: [{ fromS: 600, toS: 700 }] }, 3),
  track('Web 400 m track, 10 laps at 3.5 m/s', { ...WEB_TRACK, speedMps: 3.5 }, 3),
]

describe('replay — synthetic accuracy targets', () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.name}: within ±${scenario.tolerancePct}% on ${SEEDS.length} seeds`, () => {
      const errors = SEEDS.map((seed) => {
        const { trace, truth } = scenario.run(seed)
        const result = processTrack(trace)
        return ((result.summary.distanceM - truth.measurableDistanceM) / truth.measurableDistanceM) * 100
      })
      const worst = Math.max(...errors.map(Math.abs))
      expect(worst).toBeLessThan(scenario.tolerancePct)
    })
  }
})

// ─── Real recordings ─────────────────────────────────────────────────────────

interface FixtureExpectation {
  /** Measured reference distance of the route. */
  referenceKm?: number
  /** Allowed |error| in %; defaults to 2 (Android) or 3 (web). */
  tolerancePct?: number
  /** A stand-still recording: distance must stay under `maxDriftM`. */
  stationary?: boolean
  maxDriftM?: number
  /** Optional, from the reference device. */
  referenceElevationGainM?: number
}

const traces = import.meta.glob<string>('./__fixtures__/*.jsonl', { query: '?raw', import: 'default', eager: true })
const expectations = import.meta.glob<FixtureExpectation>('./__fixtures__/*.expect.json', { import: 'default', eager: true })

describe('replay — real recordings', () => {
  const names = Object.keys(traces).sort()
  it('has fixture expectations for every recording', () => {
    for (const name of names) expect(expectations[name.replace(/\.jsonl$/, '.expect.json')]).toBeDefined()
  })

  for (const name of names) {
    const expectation = expectations[name.replace(/\.jsonl$/, '.expect.json')]
    if (!expectation) continue
    it(name.replace('./__fixtures__/', ''), () => {
      const { trace } = parseSpikeTrace(traces[name])
      const result = processTrack(trace)
      if (expectation.stationary) {
        const limit = expectation.maxDriftM ?? (trace.platform === 'web' ? 30 : 20)
        expect(result.summary.distanceM).toBeLessThan(limit)
      }
      if (expectation.referenceKm !== undefined) {
        const tolerance = expectation.tolerancePct ?? (trace.platform === 'web' ? 3 : 2)
        const errorPct = ((result.summary.distanceM / 1000 - expectation.referenceKm) / expectation.referenceKm) * 100
        expect(Math.abs(errorPct)).toBeLessThan(tolerance)
      }
      if (expectation.referenceElevationGainM !== undefined && result.summary.elevationGainM !== null) {
        const ratio = result.summary.elevationGainM / expectation.referenceElevationGainM
        expect(ratio).toBeGreaterThan(0.85)
        expect(ratio).toBeLessThan(1.15)
      }
    })
  }
})
