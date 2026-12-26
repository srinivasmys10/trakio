import { isValidISODate } from './dates'

// ─── CHANGELOG.md parser ──────────────────────────────────────────────────────
// The repo's root CHANGELOG.md is bundled at build time (see src/data/changelog.ts).
// One release is a `## <version> — <YYYY-MM-DD>` heading followed by `-` bullets.

export interface ReleaseNote {
  version: string
  /** ISO date, or null when the heading has no valid date. */
  date: string | null
  changes: string[]
}

const HEADING_RE = /^##\s+v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:\s+[—–-]\s+(\d{4}-\d{2}-\d{2}))?\s*$/
const BULLET_RE = /^\s*[-*]\s+(.+?)\s*$/

function coreVersion(version: string): number[] {
  return version.split(/[-+]/, 1)[0].split('.').map(Number)
}

/** Descending order, so the newest release is always first. */
function compareReleases(a: ReleaseNote, b: ReleaseNote): number {
  if (a.date && b.date && a.date !== b.date) return a.date < b.date ? 1 : -1
  if (a.date && !b.date) return -1
  if (!a.date && b.date) return 1
  const av = coreVersion(a.version)
  const bv = coreVersion(b.version)
  for (let i = 0; i < 3; i++) {
    if (av[i] !== bv[i]) return bv[i] - av[i]
  }
  return b.version.localeCompare(a.version)
}

/**
 * Parses release sections from Markdown. Headings outside the release format
 * (including the `# Changelog` title) and releases with no bullet changes are
 * ignored; entries are returned newest first.
 */
export function parseChangelog(markdown: string): ReleaseNote[] {
  const releases: ReleaseNote[] = []
  let current: ReleaseNote | null = null

  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING_RE.exec(line)
    if (heading) {
      if (current) releases.push(current)
      const date = heading[2] && isValidISODate(heading[2]) ? heading[2] : null
      current = { version: heading[1], date, changes: [] }
      continue
    }
    if (/^##\s+/.test(line)) {
      if (current) releases.push(current)
      current = null
      continue
    }
    if (!current) continue
    const bullet = BULLET_RE.exec(line)
    if (bullet) current.changes.push(bullet[1])
  }
  if (current) releases.push(current)

  return releases.filter(release => release.changes.length > 0).sort(compareReleases)
}
