import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isNative: true,
  platform: 'android' as 'android' | 'ios' | 'web',
  addListener: vi.fn(),
  exitApp: vi.fn(),
  toggleEdgeGestureHandler: vi.fn(),
}))

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: mocks.addListener,
    exitApp: mocks.exitApp,
    toggleEdgeGestureHandler: mocks.toggleEdgeGestureHandler,
  },
}))

vi.mock('./platform', () => ({
  isNativeApp: () => mocks.isNative,
  currentPlatform: () => mocks.platform,
}))

import {
  registerNativeBackHandler, setRouterNavigateBack,
} from './navigation'

type Listener = (event: Record<string, unknown>) => void

function captureListeners() {
  const listeners: Record<string, Listener> = {}
  const removals: Array<ReturnType<typeof vi.fn>> = []
  mocks.addListener.mockImplementation(async (eventName: string, listener: Listener) => {
    listeners[eventName] = listener
    const remove = vi.fn(async () => {})
    removals.push(remove)
    return { remove }
  })
  return { listeners, removals }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}

beforeEach(() => {
  vi.resetAllMocks()
  setRouterNavigateBack(null)
  mocks.isNative = true
  mocks.platform = 'android'
  mocks.exitApp.mockResolvedValue(undefined)
  mocks.toggleEdgeGestureHandler.mockResolvedValue(undefined)
})

afterEach(() => {
  setRouterNavigateBack(null)
  vi.unstubAllGlobals()
})

describe('native back listener registration', () => {
  it('registers listeners before enabling edge gestures, then restores defaults on cleanup', async () => {
    const order: string[] = []
    const removals: Array<ReturnType<typeof vi.fn>> = []
    mocks.addListener.mockImplementation(async (eventName: string) => {
      order.push(eventName)
      const remove = vi.fn(async () => {})
      removals.push(remove)
      return { remove }
    })
    mocks.toggleEdgeGestureHandler.mockImplementation(async () => {
      order.push('toggle:true')
    })

    const stop = await registerNativeBackHandler()
    expect(order).toEqual(['edgeGesture', 'backButton', 'toggle:true'])
    expect(mocks.toggleEdgeGestureHandler).toHaveBeenCalledWith({ enabled: true })

    stop()
    expect(removals.every(remove => remove.mock.calls.length === 1)).toBe(true)
    expect(mocks.toggleEdgeGestureHandler).toHaveBeenLastCalledWith({ enabled: false })
  })

  it('keeps Capacitor default back handling when the edge listener cannot register', async () => {
    mocks.addListener.mockImplementation(async (eventName: string) => {
      if (eventName === 'edgeGesture') throw new Error('edge listener unavailable')
      return { remove: vi.fn(async () => {}) }
    })

    const stop = await registerNativeBackHandler()
    expect(mocks.toggleEdgeGestureHandler).not.toHaveBeenCalled()
    expect(mocks.addListener).toHaveBeenCalledWith('backButton', expect.any(Function))
    stop()
  })

  it('navigates with browser history before the router mounts and router after', async () => {
    const { listeners } = captureListeners()
    const stop = await registerNativeBackHandler()
    const back = vi.fn()
    vi.stubGlobal('window', { history: { state: { idx: 1 }, length: 2, back } })

    listeners.edgeGesture({ phase: 'commit', swipeEdge: 'left' })
    await flush()
    expect(back).toHaveBeenCalledTimes(1)

    const routerBack = vi.fn()
    setRouterNavigateBack(routerBack)
    listeners.backButton({})
    await flush()
    expect(routerBack).toHaveBeenCalledTimes(1)
    expect(back).toHaveBeenCalledTimes(1)
    stop()
  })

  it('handles only committed left-edge gestures on iOS', async () => {
    mocks.platform = 'ios'
    const { listeners } = captureListeners()
    const stop = await registerNativeBackHandler()
    const back = vi.fn()
    const routerBack = vi.fn()
    vi.stubGlobal('window', { history: { state: { idx: 1 }, length: 2, back } })
    setRouterNavigateBack(routerBack)

    listeners.edgeGesture({ phase: 'start', swipeEdge: 'left' })
    listeners.edgeGesture({ phase: 'progress', swipeEdge: 'left' })
    listeners.edgeGesture({ phase: 'commit', swipeEdge: 'right' })
    listeners.edgeGesture({ phase: 'commit', swipeEdge: 'none' })
    await flush()
    expect(back).not.toHaveBeenCalled()
    expect(routerBack).not.toHaveBeenCalled()

    listeners.edgeGesture({ phase: 'commit', swipeEdge: 'left' })
    await flush()
    expect(routerBack).toHaveBeenCalledTimes(1)
    stop()
  })
})
