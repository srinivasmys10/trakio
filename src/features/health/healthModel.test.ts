import { describe, expect, it } from 'vitest'
import { availabilityText, importSummaryText, linkText } from './healthModel'

describe('Google Health wording', () => {
  it('explains availability and connection', () => {
    expect(availabilityText(null).action).toBeNull()
    expect(availabilityText({ availability: 'update_required', granted: [] }).action).toBe('update')
    expect(availabilityText({ availability: 'available', granted: [] }).title).toBe('Not connected')
    const partial = availabilityText({ availability: 'available', granted: ['exercise_write', 'route_write', 'exercise_read'] })
    expect(partial.title).toBe('Connected')
    expect(partial.body).toMatch(/^Trakio can save some run data and read some run data\. Note: saving is missing permission for distance, pace, heart rate, elevation; reading is missing permission for routes, distance, pace, heart rate, elevation, calories, cadence\.$/)
    const full = availabilityText({
      availability: 'available',
      granted: ['exercise_write', 'route_write', 'distance_write', 'speed_write', 'heart_rate_write', 'elevation_write', 'exercise_read', 'route_read', 'distance_read', 'speed_read', 'heart_rate_read', 'elevation_read', 'calories_read', 'cadence_read'],
    })
    expect(full.title).toBe('Connected')
    expect(full.body).toBe('Trakio can save runs and read runs from other apps.')
  })

  it('summarises an import', () => {
    expect(importSummaryText({ imported: 0, alreadyImported: 0, duplicates: 0, withoutRoute: 0, failed: 0 })).toBe('No new runs in the last 30 days.')
    expect(importSummaryText({ imported: 2, alreadyImported: 1, duplicates: 1, withoutRoute: 1, failed: 0 }))
      .toBe('2 runs imported, 1 without a route, 1 already in Trakio, 1 skipped as the same run from another source.')
  })

  it('describes a run’s sync state', () => {
    expect(linkText(null)).toBeNull()
    const base = { clientRecordIds: [], version: 1, syncedAtWall: 1, problem: null }
    expect(linkText({ ...base, status: 'synced' })).toBe('Saved to Google Health')
    expect(linkText({ ...base, status: 'pending', problem: 'permission' })).toMatch(/allow Trakio/)
  })
})
