import { describe, expect, it, vi } from 'vitest'

const { loadRunningMock, getRunningStateMock, syncLedgerMock, planSessionsMock } = vi.hoisted(() => ({
  loadRunningMock: vi.fn(),
  getRunningStateMock: vi.fn(),
  syncLedgerMock: vi.fn(),
  planSessionsMock: vi.fn(() => []),
}))

vi.mock('../../features/running/runningStore', () => ({
  getRunningState: getRunningStateMock,
  loadRunning: loadRunningMock,
}))
vi.mock('../../lib/arcadeLedger', () => ({ syncLedger: syncLedgerMock }))
vi.mock('../marathon', () => ({ planSessions: planSessionsMock }))

import { refreshArcade } from './summary'

describe('refreshArcade', () => {
  it('runs a queued refresh with the latest owner and date', async () => {
    let resolveFirst!: () => void
    const firstLoad = new Promise<void>(resolve => { resolveFirst = resolve })
    loadRunningMock.mockImplementation((owner: string) => owner === 'user-a' ? firstLoad : Promise.resolve())
    getRunningStateMock.mockReturnValue({
      owner: 'user-a', status: 'ready', plan: null, done: new Set(), freeRuns: [],
    })
    syncLedgerMock.mockResolvedValue([])

    const firstRequest = refreshArcade('user-a', '2026-12-25')
    const queued = refreshArcade('user-b', '2026-12-26')
    expect(queued).toBe(firstRequest)

    resolveFirst()
    await firstRequest
    await vi.waitFor(() => {
      expect(syncLedgerMock.mock.calls.map(call => call[1])).toContain('2026-12-26')
    })
    expect(syncLedgerMock.mock.calls.filter(call => call[1] === '2026-12-25')).toHaveLength(1)
    expect(syncLedgerMock.mock.calls.filter(call => call[1] === '2026-12-26')).toHaveLength(1)
  })
})
