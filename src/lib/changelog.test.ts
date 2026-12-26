import { describe, expect, it } from 'vitest'
import { parseChangelog } from './changelog'

describe('parseChangelog', () => {
  it('parses version, date and bullet changes', () => {
    const markdown = `# Changelog

Preamble text is ignored.

## 1.5.0 — 2026-12-27

- Added feature requests
- Added a changelog page

## v1.4.0 - 2026-11-10
* Shared mode theming
* Walk logging
`
    expect(parseChangelog(markdown)).toEqual([
      {
        version: '1.5.0',
        date: '2026-12-27',
        changes: ['Added feature requests', 'Added a changelog page'],
      },
      { version: '1.4.0', date: '2026-11-10', changes: ['Shared mode theming', 'Walk logging'] },
    ])
  })

  it('sorts by date descending, then version descending', () => {
    const markdown = `## 1.2.0 - 2026-01-01
- old
## 1.3.0 - 2026-02-01
- newer
## 1.10.0 - 2026-02-01
- same day, higher version
## 2.0.0
- undated
`
    expect(parseChangelog(markdown).map(release => release.version)).toEqual(['1.10.0', '1.3.0', '1.2.0', '2.0.0'])
  })

  it('ignores invalid dates, unreleased sections and empty releases', () => {
    const markdown = `## Unreleased
- this should not attach to the next release
## 1.4.0 - 2026-02-30
- bad date falls back to undated
## 1.3.0
## 1.2.0 - 2026-01-01
- kept
`
    expect(parseChangelog(markdown)).toEqual([
      { version: '1.2.0', date: '2026-01-01', changes: ['kept'] },
      { version: '1.4.0', date: null, changes: ['bad date falls back to undated'] },
    ])
  })

  it('returns an empty list for empty or changelog-free input', () => {
    expect(parseChangelog('')).toEqual([])
    expect(parseChangelog('# Changelog\n\nNo releases yet.')).toEqual([])
  })
})
