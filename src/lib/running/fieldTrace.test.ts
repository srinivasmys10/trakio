import { describe, expect, it } from 'vitest'
import { stationaryTrace, syntheticRun, syntheticTrackRun } from './__fixtures__/syntheticTraces'
import { evaluateFieldTrace, toSpikeJsonl, validateManifest, type FieldTraceEntry } from './fieldTrace'
import { parseSpikeTrace } from './spikeTrace'
import { processTrack } from './trackProcessing'

const entry = (over: Partial<FieldTraceEntry>): FieldTraceEntry => ({
  file: 'x.jsonl', kind: 'road', device: 'Test phone', platform: 'android', referenceM: 5000, ...over,
})

describe('toSpikeJsonl', () => {
  it('round-trips through the spike parser', () => {
    const { trace } = syntheticRun({ seed: 3, distanceKm: 1, baroNoiseM: 0.2, climbM: 10, hidden: [{ fromS: 100, toS: 130 }] })
    const parsed = parseSpikeTrace(toSpikeJsonl(trace))
    expect(parsed.stoppedCleanly).toBe(true)
    expect(parsed.trace.fixes).toHaveLength(trace.fixes.length)
    expect(parsed.trace.interruptions).toEqual(trace.interruptions)
    const a = processTrack(trace).summary
    const b = processTrack(parsed.trace).summary
    expect(Math.abs(a.distanceM - b.distanceM)).toBeLessThan(0.5)
    // The barometer channel goes through hPa and back (ISA formula, different reference): within a metre.
    expect(Math.abs((a.elevationGainM ?? 0) - (b.elevationGainM ?? 0))).toBeLessThan(1)
  })
})

describe('evaluateFieldTrace', () => {
  it('passes a 400 m track run against its known distance', () => {
    const { trace, truth } = syntheticTrackRun({})
    const r = evaluateFieldTrace(toSpikeJsonl(trace), entry({ kind: 'track', referenceM: Math.round(truth.measurableDistanceM) }))
    expect(r.failures).toEqual([])
    expect(Math.abs(r.errorPct ?? 99)).toBeLessThan(2)
    expect(r.coverage).toBeGreaterThan(0.95)
  })

  it('reports a distance miss outside the tolerance', () => {
    const { trace } = syntheticRun({ seed: 4, distanceKm: 2 })
    const r = evaluateFieldTrace(toSpikeJsonl(trace), entry({ referenceM: 2300 }))
    expect(r.failures.join()).toMatch(/distance error -1\d\.\d+% outside ±2%/)
  })

  it('uses the web tolerance for web traces', () => {
    const { trace } = syntheticRun({ seed: 4, distanceKm: 2 })
    const measured = processTrack(trace).summary.distanceM
    const r = evaluateFieldTrace(toSpikeJsonl(trace), entry({ platform: 'web', referenceM: measured / 1.025 }))
    expect(r.failures).toEqual([])
  })

  it('scores stationary drift in metres', () => {
    const trace = stationaryTrace(300)
    const r = evaluateFieldTrace(toSpikeJsonl(trace), entry({ kind: 'stationary', referenceM: 0 }))
    expect(r.failures).toEqual([])
    const strict = evaluateFieldTrace(toSpikeJsonl(trace), entry({ kind: 'stationary', referenceM: 0, maxDriftM: 0 }))
    expect(strict.failures.join()).toMatch(/drift/)
  })

  it('checks elevation gain against the reference watch', () => {
    const { trace } = syntheticRun({ seed: 6, distanceKm: 2, climbM: 20, baroNoiseM: 0.2 })
    const gain = processTrack(trace).summary.elevationGainM ?? 0
    expect(evaluateFieldTrace(toSpikeJsonl(trace), entry({ kind: 'hilly', referenceM: null, referenceElevationGainM: gain * 1.1 })).failures).toEqual([])
    expect(evaluateFieldTrace(toSpikeJsonl(trace), entry({ kind: 'hilly', referenceM: null, referenceElevationGainM: gain * 2 })).failures.join()).toMatch(/elevation/)
  })
})

describe('validateManifest', () => {
  it('accepts valid entries', () => {
    expect(validateManifest([entry({ file: 'a.jsonl' })])).toHaveLength(1)
  })

  it('lists every problem', () => {
    expect(() => validateManifest([
      { file: '../a.jsonl', kind: 'road', device: 'x', platform: 'android', referenceM: 1 },
      { file: 'b.jsonl', kind: 'beach', device: '', platform: 'ios', referenceM: null },
      { file: 'c.jsonl', kind: 'track', device: 'x', platform: 'android', referenceM: null },
    ])).toThrow(/file must be a \.jsonl name[\s\S]*kind must be one of[\s\S]*platform must be[\s\S]*device is required[\s\S]*track traces need a referenceM/)
    expect(() => validateManifest({})).toThrow(/array/)
  })
})
