#!/usr/bin/env node
// Builds the production bundle with a local fake Supabase target, then runs the
// PWA/service-worker Playwright suite against `vite preview`.
import { spawnSync } from 'node:child_process'

const env = {
  ...process.env,
  VITE_SUPABASE_URL: 'http://127.0.0.1:54399',
  VITE_SUPABASE_ANON_KEY: 'e2e-anon-key',
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

const build = spawnSync(npm, ['run', 'build'], { stdio: 'inherit', env })
if (build.status !== 0) process.exit(build.status ?? 1)

const playwright = spawnSync(npx, ['playwright', 'test', '--config', 'playwright.pwa.config.ts'], {
  stdio: 'inherit',
  env,
})
process.exit(playwright.status ?? 1)
