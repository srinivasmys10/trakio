import { describe, expect, it } from 'vitest'
import { shouldRegisterServiceWorker } from './platform'

describe('native platform helpers', () => {
  it('registers the service worker only in production web builds with support', () => {
    expect(shouldRegisterServiceWorker({ isProd: true, isNative: false, hasServiceWorker: true })).toBe(true)
    expect(shouldRegisterServiceWorker({ isProd: false, isNative: false, hasServiceWorker: true })).toBe(false)
    expect(shouldRegisterServiceWorker({ isProd: true, isNative: true, hasServiceWorker: true })).toBe(false)
    expect(shouldRegisterServiceWorker({ isProd: true, isNative: false, hasServiceWorker: false })).toBe(false)
  })
})
