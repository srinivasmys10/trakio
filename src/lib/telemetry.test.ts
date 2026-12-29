import { describe, expect, it, vi } from 'vitest'
import { buildTelemetryEvent, createErrorReporter, scrubTelemetryString } from './telemetry'

describe('telemetry scrubbing', () => {
  it('removes emails, tokens, ids, home paths and phone numbers', () => {
    const raw = 'Failed for alice@example.com token=abc123 Bearer secretvalue123 '
      + 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature1234567890 '
      + 'user 11111111-1111-4111-8111-111111111111 at /Users/alice/project/src/app.ts phone +1 555 123 4567'
    const scrubbed = scrubTelemetryString(raw)
    expect(scrubbed).not.toContain('alice@example.com')
    expect(scrubbed).not.toContain('abc123')
    expect(scrubbed).not.toContain('secretvalue123')
    expect(scrubbed).not.toContain('11111111-1111-4111-8111-111111111111')
    expect(scrubbed).not.toContain('/Users/alice')
    expect(scrubbed).not.toContain('555 123 4567')
    expect(scrubbed).toContain('[email]')
    expect(scrubbed).toContain('[token]')
    expect(scrubbed).toContain('[id]')
    expect(scrubbed).toContain('/Users/[user]')
  })

  it('builds a payload with route path only and component stack scrubbed', () => {
    const error = new Error('Note failed for bob@example.com')
    error.name = 'Error'
    const event = buildTelemetryEvent(error, {
      source: 'test',
      route: '/runs/11111111-1111-4111-8111-111111111111?token=secret#notes',
      componentStack: '\n    at RunDetail (alice@example.com)',
    })
    expect(event.route).toBe('/runs/[id]')
    expect(event.message).toBe('Note failed for [email]')
    expect(event.componentStack).not.toContain('alice@example.com')
    expect(event.appVersion).toBe('1.5.0')
  })
})

describe('error reporter', () => {
  it('does not send without an endpoint and swallows transport failures', () => {
    const send = vi.fn(() => { throw new Error('network down') })
    const dropped = vi.fn()
    const reporter = createErrorReporter({ send, onDropped: dropped })
    expect(reporter.report(new Error('boom'))).toBeNull()
    expect(send).not.toHaveBeenCalled()
    expect(dropped).toHaveBeenCalledOnce()

    const configured = createErrorReporter({ endpoint: 'https://telemetry.example/errors', send })
    expect(() => configured.report(new Error('boom'))).not.toThrow()
    expect(send).toHaveBeenCalledOnce()
  })

  it('deduplicates repeated errors inside the window and sends again later', () => {
    let now = 1000
    const send = vi.fn()
    const reporter = createErrorReporter({ endpoint: 'https://telemetry.example/errors', send, now: () => now })
    expect(reporter.report(new Error('boom'))).not.toBeNull()
    expect(reporter.report(new Error('boom'))).toBeNull()
    now += 61_000
    expect(reporter.report(new Error('boom'))).not.toBeNull()
    expect(send).toHaveBeenCalledTimes(2)
    const body = JSON.parse((send.mock.calls[1] as unknown as [string, string])[1]) as Record<string, unknown>
    expect(body).toMatchObject({ kind: 'error', name: 'Error', message: 'boom' })
  })
})
