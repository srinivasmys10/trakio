import { describe, expect, it } from 'vitest'
import { buildSnapshotModel, snapshotAlt, snapshotText } from './snapshotModel'
import { sampleRun } from './testRuns'

describe('buildSnapshotModel', () => {
  const run = sampleRun(3.2, { title: 'Harbour loop', notes: '  Easy.  ', rpe: 4 })

  it('uses the detail page’s formatting for every value', () => {
    const m = buildSnapshotModel({ ...run, includeRoute: true })
    expect(m.title).toBe('Harbour loop')
    expect(m.dateLine).toBe('Sun 27 Dec 2026 · 6:30 am')
    expect(m.sourceLine).toBe('Recorded on Android')
    expect(m.metrics[0]).toEqual({ id: 'distance', label: 'Distance', value: `${(run.activity.distanceM / 1000).toFixed(2)} km` })
    expect(m.notes).toBe('Easy.')
    expect(m.rpe).toBe('4/10 · Moderate')
    expect(m.footer).toBe('Made with Trakio')
  })

  it('includes the route only when asked (privacy switch)', () => {
    expect(buildSnapshotModel({ ...run, includeRoute: true }).route?.projected.length).toBeGreaterThan(0)
    expect(buildSnapshotModel({ ...run, includeRoute: false }).route).toBeNull()
  })

  it('has one bar per split with a fastest split and an average line', () => {
    const m = buildSnapshotModel({ ...run, includeRoute: false })
    expect(m.bars).toHaveLength(run.activity.splits.length)
    expect(m.bars.filter(b => b.isFastest)).toHaveLength(1)
    expect(m.averagePace).toMatch(/^\d+:\d{2} \/km$/)
    expect(m.averagePct).toBeGreaterThan(0)
  })

  it('skips the pace chart when the bars already show pace', () => {
    const ids = buildSnapshotModel({ ...run, includeRoute: false }).charts.map(c => c.id)
    expect(ids).toContain('elevation')
    expect(ids).toContain('heartRate')
    expect(ids).not.toContain('pace')
    const short = sampleRun(0.7)
    expect(buildSnapshotModel({ ...short, includeRoute: false }).charts.map(c => c.id)).toContain('pace')
  })

  it('works without a stream (summary and splits only)', () => {
    const m = buildSnapshotModel({ activity: { ...run.activity, hasRoute: false }, processed: null, stream: null, includeRoute: true })
    expect(m.route).toBeNull()
    expect(m.charts).toEqual([])
    expect(m.breaks).toBeNull()
  })

  it('has a text version for sharing and screen readers', () => {
    const m = buildSnapshotModel({ ...run, includeRoute: true })
    const text = snapshotText(m)
    expect(text.split('\n')[0]).toBe('Harbour loop — Sun 27 Dec 2026 · 6:30 am')
    expect(text).toMatch(/Splits: 1 \d+:\d{2} \/km/)
    expect(text).toContain('Effort 4/10 · Moderate')
    expect(text).toContain('Easy.')
    expect(text.endsWith('Made with Trakio')).toBe(true)
    expect(snapshotAlt(m)).toMatch(/^Run summary image: Harbour loop, .* with route, 4 splits$/)
  })
})
