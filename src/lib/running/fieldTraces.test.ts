import { describe, expect, it } from 'vitest'
import { evaluateFieldTrace, validateManifest } from './fieldTrace'

// ─── Real field traces (PLAN M6 T6, src/lib/running/__fixtures__/field/) ────
// Every trace in the manifest is replayed through the engine; a target miss
// fails the build. Empty until the M6 field sessions add traces.

const files = import.meta.glob('./__fixtures__/field/*.{json,jsonl}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const manifest = validateManifest(JSON.parse(files['./__fixtures__/field/manifest.json'] ?? '[]'))

describe('field traces', () => {
  it('has a valid manifest whose files all exist', () => {
    for (const entry of manifest) expect(files[`./__fixtures__/field/${entry.file}`], entry.file).toBeTypeOf('string')
  })

  for (const entry of manifest) {
    it(`${entry.file} (${entry.kind}, ${entry.device}) meets its target`, () => {
      const result = evaluateFieldTrace(files[`./__fixtures__/field/${entry.file}`] ?? '', entry)
      expect(result.failures, JSON.stringify(result)).toEqual([])
    })
  }
})
