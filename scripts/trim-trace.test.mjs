import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(ROOT, 'scripts', 'trim-trace.mjs')

const trace = [
  JSON.stringify({ type: 'header', platform: 'android', mode: 'fused', device: 'Pixel 8' }),
  JSON.stringify({ type: 'fix', t_ms: 0, wall: 1_000_000, lat: -33.9, lon: 151.2 }),
  JSON.stringify({ type: 'fix', t_ms: 1_000, wall: 1_001_000, lat: -33.9001, lon: 151.2001 }),
].join('\n') + '\n'

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'trakio-trim-trace-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function run(args, options = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', ...options })
}

describe('trim-trace CLI', () => {
  it('anonymises a file and supports --trim-m', () => {
    writeFileSync(join(dir, 'in.jsonl'), trace)
    const out = run(['in.jsonl', 'out.jsonl', '--trim-m', '300'], { cwd: dir })
    expect(out.status).toBe(0)
    const rows = readFileSync(join(dir, 'out.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    expect(rows[0].device).toBeUndefined()
    expect(rows[0].anonymised.trimM).toBe(300)
  })

  it('accepts a -- terminator so paths may start with --', () => {
    writeFileSync(join(dir, '--input.jsonl'), trace)
    const out = run(['--', '--input.jsonl', 'out.jsonl', '--trim-m', '0'], { cwd: dir })
    // Everything after -- is positional, so --trim-m is treated as an extra path.
    expect(out.status).toBe(2)
    const ok = run(['--trim-m', '0', '--', '--input.jsonl', 'out.jsonl'], { cwd: dir })
    expect(ok.status).toBe(0)
    expect(readFileSync(join(dir, 'out.jsonl'), 'utf8')).toContain('anonymised')
  })

  it('rejects missing, non-numeric and negative --trim-m values', () => {
    writeFileSync(join(dir, 'in.jsonl'), trace)
    for (const args of [
      ['in.jsonl', 'out.jsonl', '--trim-m'],
      ['in.jsonl', 'out.jsonl', '--trim-m', 'abc'],
      ['in.jsonl', 'out.jsonl', '--trim-m', ''],
      ['in.jsonl', 'out.jsonl', '--trim-m', '-50'],
      ['in.jsonl', 'out.jsonl', '--trim-m', '--other'],
      ['in.jsonl', 'out.jsonl', '--unknown'],
    ]) {
      const result = run(args, { cwd: dir })
      expect(result.status, args.join(' ')).toBe(2)
      expect(result.stderr, args.join(' ')).toMatch(/--trim-m|Unknown option/)
    }
  })

  it('refuses to overwrite the input file in place', () => {
    writeFileSync(join(dir, 'in.jsonl'), trace)
    const result = run(['in.jsonl', 'in.jsonl'], { cwd: dir })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/different files/)
  })
})
