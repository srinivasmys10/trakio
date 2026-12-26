import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { it } from 'vitest'
import { validateManifest } from '../../src/lib/running/fieldTrace'
import { DEFAULT_GRID, expandGrid, formatSweepTable, judge, sweep, traceReport, type Grid } from '../../src/lib/running/tuning'

// ─── npm run tune (PLAN M6 T7, docs/m6-field-testing.md §8) ──────────────────
//
//   npm run tune                                   sweep DEFAULT_GRID over all field traces
//   TUNE_GRID='{"smoothingWindow":[1,3,5]}' npm run tune
//   TRACE=raw.jsonl REF_KM=4 npm run tune          one trace through the production engine
//   TRACE=raw.jsonl PLATFORM=web npm run tune
//
// Prints Markdown for PLAN §10. Works on raw (un-anonymised) traces too; they
// never leave your machine.

const FIELD = fileURLToPath(new URL('../../src/lib/running/__fixtures__/field', import.meta.url))

it('tune', () => {
  const env = process.env
  if (env.TRACE) {
    const platform = env.PLATFORM === 'web' ? 'web' : 'android'
    const referenceKm = env.REF_KM ? Number(env.REF_KM) : undefined
    console.log(traceReport(readFileSync(env.TRACE, 'utf8'), { file: basename(env.TRACE), platform, referenceKm }))
    return
  }
  const manifest = validateManifest(JSON.parse(readFileSync(join(FIELD, 'manifest.json'), 'utf8')))
  const present = new Set(readdirSync(FIELD))
  const cases = manifest.filter(e => present.has(e.file)).map(entry => ({ entry, text: readFileSync(join(FIELD, entry.file), 'utf8') }))
  if (cases.length === 0) {
    console.log('No field traces yet: add anonymised traces and manifest entries (src/lib/running/__fixtures__/field/README.md).')
    return
  }
  const grid: Grid = env.TUNE_GRID ? JSON.parse(env.TUNE_GRID) : DEFAULT_GRID
  const rows = judge(sweep(cases, expandGrid(grid)))
  console.log(`${cases.length} field traces, ${rows.length - 1} candidate settings\n`)
  console.log(formatSweepTable(rows))
})
