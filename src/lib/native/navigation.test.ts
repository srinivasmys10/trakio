import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canNavigateBackInApp, closeTopOverlay, handleNativeBack, type BackActionDeps,
} from './navigation'

afterEach(() => {
  vi.unstubAllGlobals()
})

function deps(overrides: Partial<BackActionDeps> = {}): BackActionDeps {
  return {
    hasOverlay: () => false,
    closeOverlay: vi.fn(),
    canNavigateBack: () => false,
    navigateBack: vi.fn(),
    exitApp: vi.fn(async () => {}),
    platform: 'android',
    ...overrides,
  }
}

describe('native back navigation', () => {
  it('uses the router history index when available, then history length', () => {
    expect(canNavigateBackInApp({ idx: 0 }, 10)).toBe(false)
    expect(canNavigateBackInApp({ idx: 2 }, 1)).toBe(true)
    expect(canNavigateBackInApp({ idx: 'unknown' }, 3)).toBe(true)
    expect(canNavigateBackInApp(null, 1)).toBe(false)
    expect(canNavigateBackInApp(null, 2)).toBe(true)
  })

  it('closes an overlay before navigating', async () => {
    const action = deps({ hasOverlay: () => true, canNavigateBack: () => true })
    await expect(handleNativeBack(action)).resolves.toBe('overlay')
    expect(action.closeOverlay).toHaveBeenCalledTimes(1)
    expect(action.navigateBack).not.toHaveBeenCalled()
  })

  it('navigates back when history is available', async () => {
    const action = deps({ canNavigateBack: () => true })
    await expect(handleNativeBack(action)).resolves.toBe('navigate')
    expect(action.navigateBack).toHaveBeenCalledTimes(1)
    expect(action.exitApp).not.toHaveBeenCalled()
  })

  it('exits Android at the root but leaves iOS at the root', async () => {
    const android = deps({ platform: 'android' })
    await expect(handleNativeBack(android)).resolves.toBe('exit')
    expect(android.exitApp).toHaveBeenCalledTimes(1)

    const ios = deps({ platform: 'ios' })
    await expect(handleNativeBack(ios)).resolves.toBe('noop')
    expect(ios.exitApp).not.toHaveBeenCalled()
  })
})

describe('native overlay closing', () => {
  class FakeKeyboardEvent extends Event {
    key: string
    code: string
    constructor(type: string, init: KeyboardEventInit = {}) {
      super(type, init)
      this.key = init.key ?? ''
      this.code = init.code ?? ''
    }
  }

  function fakeDocument(overlays: unknown[], onDocumentDispatch?: (event: Event) => boolean): Document {
    return {
      querySelectorAll: () => overlays,
      dispatchEvent: (event: Event) => onDocumentDispatch?.(event) ?? true,
    } as unknown as Document
  }

  it('closes a native dialog through its cancel event and close fallback', () => {
    vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent)
    const events: string[] = []
    let open = true
    const dialog = {
      tagName: 'DIALOG',
      hasAttribute: (name: string) => name === 'open' && open,
      dispatchEvent: (event: Event) => { events.push(event.type); return true },
      close: vi.fn(() => { open = false; events.push('close') }),
    }
    closeTopOverlay(fakeDocument([dialog]))
    expect(events).toEqual(['cancel', 'keydown', 'close'])
    expect(dialog.close).toHaveBeenCalledTimes(1)
  })

  it('lets an onCancel handler close the dialog without double-closing it', () => {
    vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent)
    const dialog = {
      tagName: 'DIALOG',
      hasAttribute: (name: string) => name === 'open',
      dispatchEvent: (event: Event) => {
        // React's onCancel calls preventDefault and closes through state.
        if (event.type === 'cancel') event.preventDefault()
        return !event.defaultPrevented
      },
      close: vi.fn(),
    }
    closeTopOverlay(fakeDocument([dialog]))
    expect(dialog.close).not.toHaveBeenCalled()
  })

  it('dispatches Escape on the topmost non-dialog overlay', () => {
    vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent)
    const received: Array<{ target: string; key: string; bubbles: boolean }> = []
    const makeOverlay = (name: string) => ({
      tagName: 'DIV',
      dispatchEvent: (event: Event) => {
        const keyEvent = event as FakeKeyboardEvent
        received.push({ target: name, key: keyEvent.key, bubbles: keyEvent.bubbles })
        return true
      },
    })
    const lower = makeOverlay('dialog-role')
    const top = makeOverlay('alertdialog')
    closeTopOverlay(fakeDocument([lower, top]))
    expect(received).toEqual([{ target: 'alertdialog', key: 'Escape', bubbles: true }])
  })
})
