#!/usr/bin/env node
// Verifies that every local migration is recorded in the target project and
// that the critical restore/username RPCs exist. Uses psql and SUPABASE_DB_URL.
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { postgresConnection } from './pg-connection.mjs'

const dbUrl = process.env.SUPABASE_DB_URL
if (!dbUrl) {
  console.error('SUPABASE_DB_URL is required to verify applied migrations.')
  process.exit(1)
}
if (spawnSync('psql', ['--version'], { stdio: 'ignore' }).status !== 0) {
  console.error('psql is not installed. Install the Postgres client before verifying migrations.')
  process.exit(1)
}

const { connectionString, env } = postgresConnection(dbUrl)
const localVersions = readdirSync(path.join(process.cwd(), 'supabase', 'migrations'))
  .filter(name => name.endsWith('.sql'))
  .map(name => name.slice(0, 14))
  .sort()
if (localVersions.length === 0) {
  console.error('No local migrations found under supabase/migrations.')
  process.exit(1)
}

function query(sql) {
  const result = spawnSync('psql', [connectionString, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
    env,
  })
  if (result.status !== 0) {
    console.error('psql query failed:', result.stderr.trim())
    process.exit(result.status ?? 1)
  }
  return result.stdout.split('\n').map(line => line.trim()).filter(Boolean)
}

const applied = new Set(query('select version from supabase_migrations.schema_migrations'))
const missing = localVersions.filter(version => !applied.has(version))
if (missing.length > 0) {
  console.error(`Target database is missing ${missing.length} local migration(s): ${missing.join(', ')}`)
  process.exit(1)
}

const requiredFunctions = [
  'clear_user_restore_data',
  'restore_strength_session',
  'save_strength_session',
  'save_run_activity',
  'is_username_available',
]
const functions = new Set(query(
  "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'",
))
const missingFunctions = requiredFunctions.filter(name => !functions.has(name))
if (missingFunctions.length > 0) {
  console.error(`Target database is missing required RPC(s): ${missingFunctions.join(', ')}`)
  process.exit(1)
}

const requiredTables = [
  'exercise_library',
  'workout_plans',
  'workout_day_completions',
  'strength_sessions',
  'strength_session_tombstones',
  'body_measurements',
  'gym_places',
  'user_mode_state',
  'feature_requests',
]
const tables = new Set(query(
  "select tablename from pg_tables where schemaname = 'public'",
))
const missingTables = requiredTables.filter(name => !tables.has(name))
if (missingTables.length > 0) {
  console.error(`Target database is missing required table(s): ${missingTables.join(', ')}`)
  process.exit(1)
}

console.log(`Verified ${localVersions.length} local migrations, ${requiredFunctions.length} RPCs and ${requiredTables.length} core tables on the target database.`)
