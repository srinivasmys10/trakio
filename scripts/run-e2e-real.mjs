#!/usr/bin/env node
// Runs the live-backend Playwright suite against the local Supabase stack.
// Keys come from `supabase status -o env` (never from the hosted .env file).
// Without a configured stack it exits 0 locally, or 1 in CI/required mode.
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
    'No local Supabase stack configured for real-backend E2E.\n' +
    'Start the local stack and reset migrations: npm run db:start && npm run db:reset'
  if (required) {
    console.error(message)
    process.exit(1)
  }
  console.log(`Skipping real-backend E2E (local skip mode).\n${message}`)
  process.exit(0)
}

const playwright = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['playwright', 'test', '--config', 'playwright.real.config.ts'],
  { stdio: 'inherit', env },
)
process.exit(playwright.status ?? 1)
