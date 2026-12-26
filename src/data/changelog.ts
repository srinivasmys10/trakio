import changelogMarkdown from '../../CHANGELOG.md?raw'
import { parseChangelog, type ReleaseNote } from '../lib/changelog'

/** Release notes from the repo-maintained root CHANGELOG.md, newest first. */
export const CHANGELOG: ReleaseNote[] = parseChangelog(changelogMarkdown)
