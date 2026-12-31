#!/usr/bin/env node
// F-12: keeps migration/table/restore counts in operational docs aligned with
// the actual migration files, tests/db/migrations.test.ts and restore dry run.
import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const root = process.cwd()
const migrationsDir = path.join(root, 'supabase', 'migrations')
const migrationFiles = readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
const migrationCount = migrationFiles.length

// 1. The explicit migration list in tests/db/migrations.test.ts must match disk.
const migrationsTest = readFileSync(path.join(root, 'tests', 'db', 'migrations.test.ts'), 'utf8')
const listBlock = /expect\(migrationFiles\(\)\)\.toEqual\(\[([\s\S]*?)\]\)/.exec(migrationsTest)?.[1] ?? ''
const listed = [...listBlock.matchAll(/'(\d{14}_[^']+\.sql)'/g)].map(match => match[1])
if (listed.length !== migrationFiles.length || listed.some((name, index) => name !== migrationFiles[index])) {
  console.error('tests/db/migrations.test.ts migration list is out of sync with supabase/migrations/.')
  const missing = migrationFiles.filter(name => !listed.includes(name))
  const extra = listed.filter(name => !migrationFiles.includes(name))
  if (missing.length) console.error(`  Missing from test list: ${missing.join(', ')}`)
  if (extra.length) console.error(`  Extra in test list: ${extra.join(', ')}`)
  process.exit(1)
}

// 2. Read authoritative restored row/table counts from the dry run.
const dryRun = spawnSync(process.execPath, ['scripts/db/export-restore-dry-run.mjs'], {
  cwd: root,
  encoding: 'utf8',
})
if (dryRun.status !== 0) {
  console.error('Restore dry run failed while collecting documentation counts.')
  console.error((dryRun.stderr || dryRun.stdout || '').trim().split('\n').slice(-10).join('\n'))
  process.exit(dryRun.status ?? 1)
}
const summary = /Applied (\d+) migrations to source and target \(PGlite\)\.\nExported (\d+) rows from (\d+) public tables/m.exec(dryRun.stdout)
if (!summary) {
  console.error('Could not parse migration/row/table counts from the restore dry-run output.')
  process.exit(1)
}
const [, appliedCount, rowCount, tableCount] = summary
if (Number(appliedCount) !== migrationCount) {
  console.error(`Restore dry run applied ${appliedCount} migrations; expected ${migrationCount}.`)
  process.exit(1)
}

// 3. Reject stale literals anywhere in user/operator documentation.
const docs = [
  'README.md',
  'ARCHITECTURE.md',
  ...readdirSync(path.join(root, 'docs')).filter(name => name.endsWith('.md')).map(name => `docs/${name}`),
]
const stalePatterns = [
  /\b(?:25|30|31)\s+(?:ordered\s+)?migrations\b/gi,
  /\b18\s+(?:public\s+)?tables\b/gi,
  /21 rows across 18/gi,
  /25 at the time of writing/gi,
  /\b(?:55 files|433 tests|31 database tests|15 rows across 13)\b/gi,
]
const violations = []
for (const file of docs) {
  const lines = readFileSync(path.join(root, file), 'utf8').split('\n')
  lines.forEach((line, index) => {
    for (const pattern of stalePatterns) {
      pattern.lastIndex = 0
      if (pattern.test(line)) {
        violations.push(`${file}:${index + 1}: stale count "${line.trim().slice(0, 140)}"`)
      }
    }
  })
}
if (violations.length > 0) {
  console.error('Documentation contains stale migration/table/test counts:')
  for (const violation of violations) console.error(`  ${violation}`)
  process.exit(1)
}

// 4. Key docs must mention the current counts.
const requiredDocs = [
  'README.md',
  'ARCHITECTURE.md',
  'docs/runbook.md',
  'docs/observability.md',
  'docs/release-checklist.md',
  'docs/decoupling.md',
  'docs/SSR_PLAN.md',
]
const migrationToken = new RegExp(`(?<![\\d])${migrationCount}(?![\\d])`)
for (const file of requiredDocs) {
  const text = readFileSync(path.join(root, file), 'utf8')
  if (!migrationToken.test(text) || !/migration/i.test(text)) {
    console.error(`${file} does not mention the current migration count (${migrationCount}).`)
    process.exit(1)
  }
}

for (const file of ['docs/runbook.md', 'docs/decoupling.md']) {
  const text = readFileSync(path.join(root, file), 'utf8')
  const tableToken = new RegExp(`(?<![\\d])${tableCount}(?![\\d])\\s+(?:public\\s+)?tables`, 'i')
  if (!tableToken.test(text)) {
    console.error(`${file} does not mention the current public table count (${tableCount} tables).`)
    process.exit(1)
  }
  const rowToken = new RegExp(`(?<![\\d])${rowCount}(?![\\d])\\s+rows`, 'i')
  if (!rowToken.test(text)) {
    console.error(`${file} does not mention the current restored row count (${rowCount} rows).`)
    process.exit(1)
  }
}

console.log(`Documentation drift check passed: ${migrationCount} migrations, ${rowCount} rows across ${tableCount} public tables.`)
