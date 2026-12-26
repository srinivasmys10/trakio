import { describe, expect, it } from 'vitest'
import { barScale, drawSnapshot, layoutSnapshot, snapshotPixelRatio, splitColumns, SNAPSHOT_THEMES, wrapText } from './renderSnapshot'
import { buildSnapshotModel } from './snapshotModel'
import { sampleRun } from './testRuns'
import { fakeCanvas } from './fakeCanvas'

const model = (km = 3.2, includeRoute = true, over = {}) => {
  const run = sampleRun(km, over)
  return buildSnapshotModel({ ...run, includeRoute })
}

describe('wrapText', () => {
  const { ctx } = fakeCanvas()
  ctx.font = '400 10px x' // 5.5 px per character

  it('wraps words, keeps paragraph breaks and breaks over-long words', () => {
    expect(wrapText(ctx, 'one two three four', 60, 10)).toEqual(['one two', 'three four'])
    expect(wrapText(ctx, 'a\n\nb', 100, 10)).toEqual(['a', '', 'b'])
    expect(wrapText(ctx, 'x'.repeat(25), 56, 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
  })

  it('cuts to the line limit with an ellipsis', () => {
    const lines = wrapText(ctx, 'word '.repeat(40), 60, 2)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
  })
})

describe('layoutSnapshot', () => {
  it('adds the map block only when the route is included', () => {
    const { ctx } = fakeCanvas()
    const withRoute = layoutSnapshot(ctx, model(3.2, true))
    const without = layoutSnapshot(ctx, model(3.2, false))
    expect(withRoute.map).not.toBeNull()
    expect(without.map).toBeNull()
    expect(withRoute.height - without.height).toBe((withRoute.map?.h ?? 0) + 40)
  })

  it('puts long runs’ splits in columns, and drops optional columns at three', () => {
    expect(splitColumns(10, true, true)).toMatchObject({ columns: 1, rowsPerColumn: 10, elevation: true, heartRate: true })
    expect(splitColumns(43, true, true)).toMatchObject({ columns: 2, rowsPerColumn: 22, elevation: true })
    expect(splitColumns(120, true, true)).toMatchObject({ columns: 3, rowsPerColumn: 40, elevation: false, heartRate: false })
  })

  it('shows pace bars only with two or more full kilometres', () => {
    const { ctx } = fakeCanvas()
    expect(layoutSnapshot(ctx, model(3.2)).bars).not.toBeNull()
    expect(layoutSnapshot(ctx, model(0.7)).bars).toBeNull()
  })

  it('keeps a marathon within mobile canvas limits', () => {
    const { ctx } = fakeCanvas()
    const layout = layoutSnapshot(ctx, model(42.2, true, { notes: 'Long run. '.repeat(50) }))
    const ratio = snapshotPixelRatio(layout.height, 3)
    expect(layout.splitList?.cols.columns).toBe(2)
    expect(1080 * ratio * layout.height * ratio).toBeLessThanOrEqual(16_000_000)
    expect(ratio).toBeGreaterThanOrEqual(1)
  })
})

describe('snapshotPixelRatio', () => {
  it('uses up to 2× and lowers it for tall images', () => {
    expect(snapshotPixelRatio(2000, 3)).toBe(2)
    expect(snapshotPixelRatio(2000, 1)).toBe(1)
    expect(snapshotPixelRatio(6000, 2)).toBe(1.5)
    expect(snapshotPixelRatio(40_000, 2)).toBe(0.5)
    expect(snapshotPixelRatio(2000, Number.NaN)).toBe(1)
  })
})

describe('barScale', () => {
  it('spans the run’s own speed range, at least 10%', () => {
    const bars = (pcts: number[]) => ({ bars: pcts.map(pct => ({ label: '', pct, pace: '', isFastest: false, isSlowest: false, isPartial: false })) })
    const even = barScale(bars([99, 100]))
    expect(even(100)).toBe(1)
    expect(even(99)).toBeGreaterThan(0.9)
    const varied = barScale(bars([70, 100]))
    expect(varied(70)).toBeCloseTo(0.35)
    expect(varied(100)).toBe(1)
    // Identical paces: every bar the same (full) height.
    expect(barScale(bars([100, 100]))(100)).toBe(1)
  })
})

describe('drawSnapshot', () => {
  for (const [name, km, route, withMap] of [['5 km with map', 5.2, true, true], ['5 km route only', 5.2, true, false], ['no route', 3, false, false], ['marathon', 42.2, true, true]] as const) {
    it(`draws ${name} with every coordinate finite and inside the image`, () => {
      const m = model(km, route, { title: 'A very long run title that has to wrap onto a second line and then some more', notes: 'Note '.repeat(120), rpe: 7 })
      const measure = fakeCanvas()
      const layout = layoutSnapshot(measure.ctx, m)
      const canvas = fakeCanvas(layout.width, layout.height)
      drawSnapshot(canvas.ctx, m, layout, SNAPSHOT_THEMES.dark, withMap ? { image: {} as CanvasImageSource, attribution: '© Test tiles' } : null)
      expect(canvas.bad).toEqual([])
      const all = canvas.texts.map(t => t.text)
      expect(all).toContain('Made with Trakio')
      expect(all.some(t => t.startsWith('A VERY LONG RUN TITLE'))).toBe(true)
      expect(all).toContain('Effort 7/10 · Hard')
      expect(canvas.images).toBe(withMap ? 1 : 0)
      expect(all.includes('Map: © Test tiles')).toBe(withMap)
      expect(all.includes('Route from GPS · no map')).toBe(route && !withMap)
    })
  }

  it('uses the light palette', () => {
    const m = model(3.2, false)
    const canvas = fakeCanvas()
    drawSnapshot(canvas.ctx, m, layoutSnapshot(canvas.ctx, m), SNAPSHOT_THEMES.light, null)
    expect(canvas.texts.find(t => t.text === 'Made with Trakio')?.color).toBe('#2f7a00')
  })
})
