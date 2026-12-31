#!/usr/bin/env node
// Runs the live Supabase integration suite against the local stack.
// Reads keys from `supabase status -o env` so no secrets need to be copied.
// Without a configured stack this exits 0 locally (documented skip), or 1
// when CI=true / TRAKIO_REQUIRE_INTEGRATION=1 so CI cannot silently skip.
import { spawnSync } from 'node:child_process'

const env = { ...process.env }
const required = Boolean(env.CI) || env.TRAKIO_REQUIRE_INTEGRATION === '1'

function localStatus() {
  const result = spawnSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' })
  if (result.status !== 0) return {}
  const parsed = {}
  for (const line of result.stdout.split('\n')) {
    const match = /^([A-Z0-9_]+)="?([^"]*)"?\s*$/.exec(line.trim())
    if (match) parsed[match[1]] = match[2]
  }
  return parsed
}

const status = localStatus()
env.SUPABASE_TEST_URL = env.SUPABASE_TEST_URL ?? status.API_URL ?? status.SUPABASE_URL
env.SUPABASE_TEST_ANON_KEY = env.SUPABASE_TEST_ANON_KEY ?? status.ANON_KEY ?? status.PUBLISHABLE_KEY
env.SUPABASE_TEST_SERVICE_ROLE_KEY =
  env.SUPABASE_TEST_SERVICE_ROLE_KEY ?? status.SERVICE_ROLE_KEY ?? status.SECRET_KEY

if (!env.SUPABASE_TEST_URL || !env.SUPABASE_TEST_ANON_KEY || !env.SUPABASE_TEST_SERVICE_ROLE_KEY) {
  const message =
    'No Supabase test instance configured.\n' +
    'Start the local stack first:  npm run db:start  (Docker required)\n' +
    'Then apply migrations:        npm run db:reset\n' +
    'Or export SUPABASE_TEST_URL / SUPABASE_TEST_ANON_KEY / SUPABASE_TEST_SERVICE_ROLE_KEY.'
  if (required) {
    console.error(message)
    process.exit(1)
  }
  console.log(`Skipping live integration tests (local skip mode).\n${message}`)
  process.exit(0)
}

const vitest = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vitest', 'run', '--config', 'vitest.integration.config.ts'],
  { stdio: 'inherit', env },
)
process.exit(vitest.status ?? 1)
