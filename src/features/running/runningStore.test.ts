import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { lib } = vi.hoisted(() => ({
  lib: {
    loadRunActivityIndex: vi.fn(),
    loadPendingRichFreeRuns: vi.fn(),
    deleteRunActivity: vi.fn(),
    restoreRunActivity: vi.fn(),
    updateRunActivityDetails: vi.fn(),
    loadActiveEnrollment: vi.fn(),
    loadFreeRuns: vi.fn(),
    addFreeRun: vi.fn(),
    updateFreeRun: vi.fn(),
    deleteFreeRun: vi.fn(),
  },
}))

vi.mock('../../lib/supabase', () => ({ supabase: {}, supabaseUrl: 'https://example.supabase.co' }))
vi.mock('../../lib/runActivities', () => ({
  loadRunActivityIndex: lib.loadRunActivityIndex,
  loadPendingRichFreeRuns: lib.loadPendingRichFreeRuns,
  deleteRunActivity: lib.deleteRunActivity,
  restoreRunActivity: lib.restoreRunActivity,
  updateRunActivityDetails: lib.updateRunActivityDetails,
}))
vi.mock('../../lib/running', () => ({
  loadActiveEnrollment: lib.loadActiveEnrollment,
  loadFreeRuns: lib.loadFreeRuns,
  addFreeRun: lib.addFreeRun,
  updateFreeRun: lib.updateFreeRun,
  deleteFreeRun: lib.deleteFreeRun,
  startEnrollment: vi.fn(),
  stopEnrollment: vi.fn(),
}))

import { getRunningState, loadRunning, removeFreeRun, restoreFreeRun, saveFreeRun, updateRichRunDetails } from './runningStore'
import type { FreeRun } from '../../lib/running'

const RICH = '0f8fad5b-d9cb-469f-a165-70867728950e'
const PENDING = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

const richRun: FreeRun = { id: 41, ref: RICH, activityType: 'run', date: '2026-12-27', distanceM: 5012, durationS: 1800, notes: 'Loop' }
const manualRun: FreeRun = { id: 40, ref: 'aaaaaaaa-0000-4000-8000-000000000040', activityType: 'run', date: '2026-12-20', distanceM: 3000, durationS: 1000, notes: null }
const pendingRun: FreeRun = { id: -3, ref: PENDING, activityType: 'run', date: '2026-12-28', distanceM: 2000, durationS: 700, notes: null }

const summary = (id: string, title: string) => ({
  id, activityType: 'run' as const, title, startedAt: '2026-12-26T19:30:00.000Z', localDate: '2026-12-27', distanceM: 5012, movingS: 1800, source: 'phone' as const, hasRoute: true,
})

let owner = 0

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  lib.loadActiveEnrollment.mockResolvedValue(null)
  lib.loadFreeRuns.mockResolvedValue([richRun, manualRun])
  lib.loadRunActivityIndex.mockResolvedValue([summary(RICH, 'Morning Run'), summary(PENDING, 'Evening Run')])
  lib.loadPendingRichFreeRuns.mockResolvedValue([pendingRun])
  owner += 1
  await loadRunning(`owner-${owner}`)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loading', () => {
  it('keeps recorded runs whose upload is still queued and loads the detail index', () => {
    const state = getRunningState()
    expect(state.status).toBe('ready')
    expect(state.freeRuns.map(r => r.ref)).toEqual([PENDING, RICH, manualRun.ref])
    expect([...state.activities.keys()]).toEqual([RICH, PENDING])
  })

  it('never fails the page when the detail index cannot load', async () => {
    lib.loadRunActivityIndex.mockRejectedValue(new Error('relation "run_activities" does not exist'))
    lib.loadPendingRichFreeRuns.mockRejectedValue(new Error('storage broken'))
    await loadRunning('owner-x', true)
    const state = getRunningState()
    expect(state.status).toBe('ready')
    expect(state.activities.size).toBe(0)
    expect(state.freeRuns.map(r => r.ref)).toEqual([RICH, manualRun.ref])
  })
})

describe('editing from the run form', () => {
  it('only changes the notes of a recorded run', async () => {
    lib.updateRunActivityDetails.mockResolvedValue({ id: RICH, title: 'Morning Run', notes: 'From list', startedAt: '2026-12-26T19:30:00.000Z', localDate: '2026-12-27', distanceM: 5012, movingS: 1800, source: 'phone', hasRoute: true })
    const saved = await saveFreeRun({ date: '2020-01-01', distanceM: 1, durationS: 2, notes: 'From list' }, richRun.id)
    expect(lib.updateRunActivityDetails).toHaveBeenCalledWith(RICH, { notes: 'From list' })
    expect(lib.updateFreeRun).not.toHaveBeenCalled()
    expect(saved).toMatchObject({ ref: RICH, date: '2026-12-27', distanceM: 5012, notes: 'From list' })
  })

  it('still edits manual runs normally', async () => {
    lib.updateFreeRun.mockResolvedValue({ ...manualRun, distanceM: 3100 })
    await saveFreeRun({ date: manualRun.date, distanceM: 3100, durationS: 1000, notes: null }, manualRun.id)
    expect(lib.updateFreeRun).toHaveBeenCalled()
    expect(getRunningState().freeRuns.find(r => r.id === manualRun.id)?.distanceM).toBe(3100)
  })

  it('updates the title shown in history after a detail edit', async () => {
    lib.updateRunActivityDetails.mockResolvedValue({ ...summary(RICH, 'Tempo'), notes: 'Hard' })
    await updateRichRunDetails(RICH, { title: 'Tempo', notes: 'Hard' })
    expect(getRunningState().activities.get(RICH)?.title).toBe('Tempo')
    expect(getRunningState().freeRuns.find(r => r.ref === RICH)?.notes).toBe('Hard')
  })
})

describe('deleting and undo', () => {
  it('deletes a recorded run through the activity API and restores it with its route', async () => {
    const backup = { activity: { id: RICH }, stream: { encoding: 'gzip-base64-json-v1', data: 'xx', sampleCount: 1, byteSize: 2, sha256: null } }
    lib.deleteRunActivity.mockResolvedValue(backup)
    await removeFreeRun(richRun)
    expect(lib.deleteRunActivity).toHaveBeenCalledWith(RICH)
    expect(lib.deleteFreeRun).not.toHaveBeenCalled()
    expect(getRunningState().freeRuns.some(r => r.ref === RICH)).toBe(false)
    expect(getRunningState().activities.has(RICH)).toBe(false)

    lib.restoreRunActivity.mockResolvedValue({ ...summary(RICH, 'Morning Run') })
    lib.loadPendingRichFreeRuns.mockResolvedValue([pendingRun, { ...richRun, id: -9 }])
    const restored = await restoreFreeRun(richRun)
    expect(lib.restoreRunActivity).toHaveBeenCalledWith(backup)
    expect(lib.addFreeRun).not.toHaveBeenCalled()
    expect(restored.id).toBe(-9)
    expect(getRunningState().freeRuns.find(r => r.ref === RICH)?.id).toBe(-9)
    expect(getRunningState().activities.has(RICH)).toBe(true)
  })

  it('puts a recorded run back in the list when the delete fails', async () => {
    lib.deleteRunActivity.mockRejectedValue(new Error('storage full'))
    await expect(removeFreeRun(richRun)).rejects.toBeInstanceOf(Error)
    expect(getRunningState().freeRuns.some(r => r.ref === RICH)).toBe(true)
    expect(getRunningState().activities.has(RICH)).toBe(true)
  })

  it('deletes and restores manual runs the old way', async () => {
    lib.deleteFreeRun.mockResolvedValue(undefined)
    lib.addFreeRun.mockResolvedValue({ ...manualRun, id: 99 })
    await removeFreeRun(manualRun)
    expect(lib.deleteFreeRun).toHaveBeenCalledWith(manualRun.id)
    await restoreFreeRun(manualRun)
    expect(lib.addFreeRun).toHaveBeenCalledWith(expect.objectContaining({ ref: manualRun.ref, distanceM: 3000 }))
  })
})
