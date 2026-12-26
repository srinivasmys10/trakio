#!/usr/bin/env node
// Anonymise a field-test trace before committing it as a fixture (PLAN M6 T8).
//
//   node scripts/trim-trace.mjs <in.jsonl> <out.jsonl> [--trim-m 300] [--]
//
// Shifts every longitude by one random offset (distances are unchanged),
// moves wall-clock times to 1 Jan 2000 and drops the session id. --trim-m N
// also removes fixes within N metres of the start and finish (changes the
// distance: don't use such a trace for a distance target).
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { anonymiseTrace } from './lib/tracePrivacy.mjs'

function fail(message) {
  console.error(message)
  process.exit(2)
}

const argv = process.argv.slice(2)
const positional = []
let trimArg
let afterTerminator = false
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]
  if (afterTerminator) {
    positional.push(arg)
    continue
  }
  if (arg === '--') {
    afterTerminator = true
    continue
  }
  if (arg === '--trim-m') {
    const value = argv[++i]
    if (value === undefined || value === '' || value.startsWith('--')) {
      fail('--trim-m requires a number of metres')
    }
    trimArg = value
    continue
  }
  if (arg.startsWith('--trim-m=')) {
    const value = arg.slice('--trim-m='.length)
    if (!value) fail('--trim-m requires a number of metres')
    trimArg = value
    continue
  }
  if (arg.startsWith('--')) fail(`Unknown option: ${arg}`)
  positional.push(arg)
}

if (positional.length !== 2) {
  fail('Usage: node scripts/trim-trace.mjs <in.jsonl> <out.jsonl> [--trim-m 300]')
}

let trimM = 0
if (trimArg !== undefined) {
  const raw = trimArg.trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    fail('--trim-m must be a number of metres')
  }
  trimM = Number(raw)
  if (!Number.isFinite(trimM) || trimM < 0) {
    fail('--trim-m must be a non-negative number of metres')
  }
}

const [input, output] = positional
if (resolve(input) === resolve(output)) {
  fail('Input and output must be different files')
}

const { text, stats } = anonymiseTrace(readFileSync(input, 'utf8'), { trimM })
writeFileSync(output, text)
console.log(`Wrote ${output}: ${stats.fixes} fixes${stats.dropped ? `, ${stats.dropped} dropped near start/finish` : ''}${stats.badLines ? `, ${stats.badLines} invalid/unreadable lines skipped` : ''}. Longitude shifted by ${stats.lonOffsetDeg.toFixed(4)}°.`)
if (trimM > 0) console.log('Note: trimming changed the distance; don\'t give this trace a referenceM in the manifest.')
