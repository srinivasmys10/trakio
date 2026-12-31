#!/usr/bin/env node
// Pre-migration backup checkpoint. Runs against the direct Postgres connection
// URL (SUPABASE_DB_URL). Never prints the URL or its credentials.
import { chmodSync, mkdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { postgresConnection } from './pg-connection.mjs'

const dbUrl = process.env.SUPABASE_DB_URL
if (!dbUrl) {
  console.error('SUPABASE_DB_URL is required for the pre-migration backup checkpoint.')
  process.exit(1)
}
if (spawnSync('pg_dump', ['--version'], { stdio: 'ignore' }).status !== 0) {
  console.error('pg_dump is not installed. Install the Postgres client matching the project major version.')
  process.exit(1)
}

const { connectionString, env } = postgresConnection(dbUrl)
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
const dir = path.resolve(process.env.BACKUP_DIR ?? path.join('backups', stamp))
mkdirSync(dir, { recursive: true, mode: 0o700 })
chmodSync(dir, 0o700)

const outputs = [
  {
    file: path.join(dir, `public-${stamp}.dump`),
    args: ['--schema=public', '--format=custom', '--no-owner', '--file', path.join(dir, `public-${stamp}.dump`), '--dbname', connectionString],
  },
  {
    file: path.join(dir, `auth-schema-${stamp}.sql`),
    args: ['--schema=auth', '--schema-only', '--no-owner', '--file', path.join(dir, `auth-schema-${stamp}.sql`), '--dbname', connectionString],
  },
]

for (const { file, args } of outputs) {
  const result = spawnSync('pg_dump', args, { stdio: ['ignore', 'inherit', 'inherit'], env })
  if (result.status !== 0) {
    console.error(`pg_dump failed for ${path.basename(file)} (exit ${result.status}).`)
    process.exit(result.status ?? 1)
  }
  const size = statSync(file).size
  if (size <= 0) {
    console.error(`Backup file is empty: ${path.basename(file)}`)
    process.exit(1)
  }
  chmodSync(file, 0o600)
  console.log(`Backup checkpoint written: ${file} (${size} bytes)`)
}

console.log(`PRE_MIGRATION_BACKUP_DIR=${dir}`)
