#!/usr/bin/env node
// Deploys the built dist/ directory through Netlify CLI (compatible host:
// Netlify or Cloudflare Pages with _headers/_redirects). Secrets are read from
// NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID and never printed.
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

if (!existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
  console.error('dist/index.html is missing. Run npm run build before deploying.')
  process.exit(1)
}
if (!process.env.NETLIFY_AUTH_TOKEN || !process.env.NETLIFY_SITE_ID) {
  console.error('NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID are required to deploy the web build.')
  process.exit(1)
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const message = process.env.DEPLOY_MESSAGE ?? `trakio ${process.env.GITHUB_SHA ?? new Date().toISOString()}`
const result = spawnSync(npx, [
  '--yes', 'netlify-cli', 'deploy',
  '--prod',
  '--dir', 'dist',
  '--site', process.env.NETLIFY_SITE_ID,
  '--message', message,
], {
  stdio: 'inherit',
  env: { ...process.env, NETLIFY_AUTH_TOKEN: process.env.NETLIFY_AUTH_TOKEN },
})
process.exit(result.status ?? 1)
