import { describe, expect, it } from 'vitest'
import type { RunActivity } from '../../../lib/running/activityRecord'
import { defaultExportFormat, exportOptions, resolveExportFormat } from './exportModel'

const base = { hasRoute: true, avgHeartRateBpm: null, avgCadenceSpm: null } as unknown as RunActivity

describe('exportOptions', () => {
  it('offers TCX and GPX for a run with a route once its data is loaded', () => {
    const options = exportOptions(base, 'ready')
    expect(options.map(o => [o.format, o.enabled])).toEqual([['tcx', true], ['gpx', true]])
    expect(defaultExportFormat(options)).toBe('tcx')
  })

  it('disables GPX without a route and explains why', () => {
    const options = exportOptions({ ...base, hasRoute: false }, 'none')
    expect(options[0].enabled).toBe(true)
    expect(options[1].enabled).toBe(false)
    expect(options[1].reason).toMatch(/no GPS route/)
  })

  it('blocks both while the route isn’t on the device, rather than exporting without it', () => {
    const options = exportOptions(base, 'unavailable')
    expect(options.every(o => !o.enabled)).toBe(true)
    expect(options[0].reason).toMatch(/Connect to the internet/)
    expect(defaultExportFormat(options)).toBeNull()
  })

  it('waits for the data to load', () => {
    expect(exportOptions(base, 'loading')[0].reason).toMatch(/Loading/)
  })

  it('keeps a valid selected format and falls back to an enabled default when options change', () => {
    const withRoute = exportOptions(base, 'ready')
    expect(resolveExportFormat('gpx', withRoute)).toBe('gpx')
    const withoutRoute = exportOptions({ ...base, hasRoute: false }, 'none')
    expect(resolveExportFormat('gpx', withoutRoute)).toBe('tcx')
    expect(resolveExportFormat(null, withRoute)).toBe('tcx')
    expect(resolveExportFormat('gpx', exportOptions(base, 'unavailable'))).toBeNull()
  })
})
