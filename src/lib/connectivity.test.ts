import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isNative: false,
  getStatus: vi.fn(),
  addListener: vi.fn(),
}))

vi.mock('@capacitor/network', () => ({
  Network: {
    getStatus: mocks.getStatus,
    addListener: mocks.addListener,
  },
}))

vi.mock('./native/platform', () => ({
  isNativeApp: () => mocks.isNative,
}))

import {
  applyNativeNetworkStatus, isDeviceOffline, resetConnectivityForTests, startNetworkMonitor,
} from './connectivity'

beforeEach(() => {
  resetConnectivityForTests()
  mocks.isNative = false
  mocks.getStatus.mockReset()
  mocks.addListener.mockReset()
})

afterEach(() => {
  resetConnectivityForTests()
  vi.unstubAllGlobals()
})

describe('native connectivity', () => {
  it('falls back to navigator.onLine before native status is known', () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(isDeviceOffline()).toBe(true)
    vi.stubGlobal('navigator', { onLine: true })
    expect(isDeviceOffline()).toBe(false)
  })

  it('tracks native status and dispatches online/offline events on transitions', () => {
    vi.stubGlobal('navigator', { onLine: true })
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })

    applyNativeNetworkStatus({ connected: false })
    expect(isDeviceOffline()).toBe(true)
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe('offline')

    // No duplicate event for an unchanged state.
    applyNativeNetworkStatus({ connected: false })
    expect(dispatchEvent).toHaveBeenCalledTimes(1)

    applyNativeNetworkStatus({ connected: true })
    expect(isDeviceOffline()).toBe(false)
    expect(dispatchEvent).toHaveBeenCalledTimes(2)
    expect((dispatchEvent.mock.calls[1][0] as Event).type).toBe('online')
  })

  it('overrides navigator.onLine with the native status', () => {
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('window', { dispatchEvent: vi.fn() })
    applyNativeNetworkStatus({ connected: false })
    expect(isDeviceOffline()).toBe(true)
    vi.stubGlobal('navigator', { onLine: false })
    applyNativeNetworkStatus({ connected: true })
    expect(isDeviceOffline()).toBe(false)
  })
})

describe('native network monitor lifecycle', () => {
  it('applies initial status before resolving and reuses an active monitor', async () => {
    mocks.isNative = true
    mocks.getStatus.mockResolvedValue({ connected: false })
    const remove = vi.fn(async () => {})
    mocks.addListener.mockResolvedValue({ remove })
    vi.stubGlobal('window', { dispatchEvent: vi.fn() })

    const first = startNetworkMonitor()
    const second = startNetworkMonitor()
    const stops = await Promise.all([first, second])

    expect(mocks.getStatus).toHaveBeenCalledTimes(1)
    expect(mocks.addListener).toHaveBeenCalledTimes(1)
    expect(isDeviceOffline()).toBe(true)
    expect(stops[0]).toBe(stops[1])
  })

  it('clears the memoized monitor on cleanup so it can restart', async () => {
    mocks.isNative = true
    mocks.getStatus.mockResolvedValue({ connected: true })
    const remove = vi.fn(async () => {})
    mocks.addListener.mockResolvedValueOnce({ remove })
    vi.stubGlobal('window', { dispatchEvent: vi.fn() })

    const stop = await startNetworkMonitor()
    stop()
    expect(remove).toHaveBeenCalledTimes(1)

    const removeSecond = vi.fn(async () => {})
    mocks.addListener.mockResolvedValueOnce({ remove: removeSecond })
    await startNetworkMonitor()

    expect(mocks.getStatus).toHaveBeenCalledTimes(2)
    expect(mocks.addListener).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('clears the memoized promise after getStatus fails and retries later', async () => {
    mocks.isNative = true
    mocks.getStatus.mockRejectedValueOnce(new Error('bridge unavailable'))
    await startNetworkMonitor()
    expect(mocks.getStatus).toHaveBeenCalledTimes(1)
    expect(mocks.addListener).not.toHaveBeenCalled()

    mocks.getStatus.mockResolvedValueOnce({ connected: true })
    mocks.addListener.mockResolvedValueOnce({ remove: vi.fn(async () => {}) })
    vi.stubGlobal('window', { dispatchEvent: vi.fn() })
    await startNetworkMonitor()

    expect(mocks.getStatus).toHaveBeenCalledTimes(2)
    expect(mocks.addListener).toHaveBeenCalledTimes(1)
  })

  it('allows a retry after addListener fails without leaking a listener', async () => {
    mocks.isNative = true
    mocks.getStatus.mockResolvedValue({ connected: true })
    mocks.addListener.mockRejectedValueOnce(new Error('bridge unavailable'))
    vi.stubGlobal('window', { dispatchEvent: vi.fn() })

    const stop = await startNetworkMonitor()
    stop()
    expect(mocks.getStatus).toHaveBeenCalledTimes(1)

    mocks.addListener.mockResolvedValueOnce({ remove: vi.fn(async () => {}) })
    await startNetworkMonitor()
    expect(mocks.getStatus).toHaveBeenCalledTimes(2)
    expect(mocks.addListener).toHaveBeenCalledTimes(2)
  })
})
