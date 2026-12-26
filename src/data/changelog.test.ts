import { describe, expect, it } from 'vitest'
import { CHANGELOG } from './changelog'

describe('bundled CHANGELOG.md', () => {
  it('has at least the current release with changes', () => {
    expect(CHANGELOG.length).toBeGreaterThan(0)
    expect(CHANGELOG.some(release => release.version === '1.5.0')).toBe(true)
    for (const release of CHANGELOG) {
      expect(release.changes.length).toBeGreaterThan(0)
    }
  })
})
