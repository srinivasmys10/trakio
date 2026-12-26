import { describe, expect, it } from 'vitest'
import { diagnosticsUnavailableMessage, formatBytes, sessionLabel } from './diagnosticsModel'

describe('diagnostics wording', () => {
  it('explains platform availability', () => {
    expect(diagnosticsUnavailableMessage('android')).toBeNull()
    expect(diagnosticsUnavailableMessage('ios')).toMatch(/Android app, not on iPhone/)
    expect(diagnosticsUnavailableMessage('web')).toBe('Diagnostics are only available in the Android app.')
  })

  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 KB')
    expect(formatBytes(300)).toBe('1 KB')
    expect(formatBytes(420_000)).toBe('410 KB')
    expect(formatBytes(3_500_000)).toBe('3.3 MB')
  })

  it('labels a kept session in the given timezone', () => {
    expect(sessionLabel({ sessionId: 'x', startedAtWall: Date.UTC(2026, 11, 26, 19, 30), bytes: 420_000 }, 'Australia/Sydney'))
      .toBe('Sun 27 Dec, 06:30 · 410 KB')
  })
})
