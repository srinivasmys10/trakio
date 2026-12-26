import { describe, expect, it } from 'vitest'
import { stationaryTrace, syntheticRun, syntheticTrackRun } from './__fixtures__/syntheticTraces'
import { toSpikeJsonl, type FieldTraceEntry } from './fieldTrace'
import { expandGrid, formatSweepTable, judge, settingsLabel, sweep, traceReport, type SweepRow } from './tuning'

function cases() {
  const track = syntheticTrackRun({})
  const road = syntheticRun({ seed: 9, distanceKm: 3 })
  const still = { trace: stationaryTrace(240, 10) }
  const e = (file: string, kind: FieldTraceEntry['kind'], referenceM: number | null): FieldTraceEntry => ({ file, kind, device: 'Test', platform: 'android', referenceM })
  return [
    { entry: e('track.jsonl', 'track', Math.round(track.truth.measurableDistanceM)), text: toSpikeJsonl(track.trace) },
    { entry: e('road.jsonl', 'road', Math.round(road.truth.measurableDistanceM)), text: toSpikeJsonl(road.trace) },
    { entry: e('still.jsonl', 'stationary', 0), text: toSpikeJsonl(still.trace) },
  ]
}

describe('expandGrid', () => {
  it('builds every combination', () => {
    expect(expandGrid({ smoothingWindow: [1, 3], minStepM: [2, 4] })).toEqual([
      { smoothingWindow: 1, minStepM: 2 }, { smoothingWindow: 1, minStepM: 4 },
      { smoothingWindow: 3, minStepM: 2 }, { smoothingWindow: 3, minStepM: 4 },
    ])
    expect(expandGrid({})).toEqual([])
  })

  it('refuses a grid too large to run', () => {
    expect(() => expandGrid({ smoothingWindow: Array.from({ length: 30 }, (_, i) => i), minStepM: Array.from({ length: 30 }, (_, i) => i) })).toThrow(/combinations/)
  })

  it('labels settings', () => {
    expect(settingsLabel({})).toBe('current defaults')
    expect(settingsLabel({ smoothingWindow: 5 })).toBe('smoothingWindow=5')
  })
})

describe('sweep and judge', () => {
  const rows = judge(sweep(cases(), [{ smoothingWindow: 1, movingChordAccuracyFactor: 0, stationaryAccuracyFactor: 0, minStepM: 0 }, { smoothingWindow: 3 }]))

  it('scores the defaults first, by route kind', () => {
    expect(rows[0].label).toBe('current defaults')
    expect(Object.keys(rows[0].byKind).sort()).toEqual(['road', 'stationary', 'track'])
    expect(rows[0].failures).toBe(0)
    expect(rows[0].byKind.track?.mean).toBeLessThan(2)
  })

  it('rejects a setting that makes any route kind worse (no jitter filter inflates every distance)', () => {
    expect(rows[1].byKind.stationary?.mean ?? 0).toBeGreaterThan(rows[0].byKind.stationary?.mean ?? 0)
    expect(rows[1].acceptable).toBe(false)
  })

  it('does not accept a setting identical to the defaults (nothing improves)', () => {
    expect(rows[2].acceptable).toBe(false)
  })

  it('accepts a setting that is better somewhere and worse nowhere', () => {
    const base: SweepRow = { label: 'a', settings: {}, failures: 0, byKind: { road: { n: 1, mean: 1.2, max: 1.2, failures: 0 }, stationary: { n: 1, mean: 3, max: 3, failures: 0 } } }
    const cand: SweepRow = { label: 'b', settings: {}, failures: 0, byKind: { road: { n: 1, mean: 0.9, max: 0.9, failures: 0 }, stationary: { n: 1, mean: 3.8, max: 3.8, failures: 0 } } }
    expect(judge([base, cand])[1].acceptable).toBe(true)
    const worse: SweepRow = { ...cand, byKind: { ...cand.byKind, road: { n: 1, mean: 1.6, max: 1.6, failures: 0 } } }
    expect(judge([base, worse])[1].acceptable).toBe(false)
  })

  it('formats a Markdown table', () => {
    const table = formatSweepTable(rows)
    expect(table.split('\n')).toHaveLength(2 + rows.length)
    expect(table).toContain('| current defaults |')
    expect(table).toContain('stationary drift m')
    expect(table).toContain('baseline')
  })
})

describe('traceReport', () => {
  it('reports the production engine’s distance against a reference', () => {
    const { trace, truth } = syntheticTrackRun({})
    const report = traceReport(toSpikeJsonl(trace), { file: 'a.jsonl', platform: 'android', referenceKm: truth.measurableDistanceM / 1000, kind: 'track' })
    expect(report).toMatch(/Distance \d+\.\d{3} km · reference/)
    expect(report).toMatch(/PASS$/)
  })

  it('says when there is nothing to compare', () => {
    const { trace } = syntheticRun({ seed: 2, distanceKm: 0.5 })
    expect(traceReport(toSpikeJsonl(trace), { file: 'a.jsonl', platform: 'web' })).toMatch(/No reference distance/)
  })
})
