import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SNAPSHOT_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from '../../src/lib/snapshotBoot'

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')

function hash(source: string): string {
  return `'sha256-${createHash('sha256').update(source).digest('base64')}'`
}

describe('public/_headers', () => {
  it('sets the production security headers', () => {
    for (const header of [
      'Content-Security-Policy:',
      'Strict-Transport-Security:',
      'X-Content-Type-Options: nosniff',
      'X-Frame-Options: DENY',
      'Cross-Origin-Opener-Policy: same-origin',
      'Referrer-Policy: strict-origin-when-cross-origin',
      'Permissions-Policy:',
    ]) {
      expect(headers).toContain(header)
    }
  })

  it('restricts scripts to self, the boot-script hashes and wasm', () => {
    const csp = headers.match(/Content-Security-Policy: ([^\n]+)/)?.[1] ?? ''
    const scriptSrc = csp.split(';').map((part: string) => part.trim()).find((part: string) => part.startsWith('script-src ')) ?? ''
    expect(scriptSrc).toBe(
      `script-src 'self' ${hash(THEME_BOOT_SCRIPT)} ${hash(SNAPSHOT_BOOT_SCRIPT)} 'wasm-unsafe-eval'`,
    )
    expect(scriptSrc).not.toContain('unsafe-inline')
    expect(scriptSrc).not.toContain("'unsafe-eval'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
  })
})
