#!/usr/bin/env node
// F-06: verifies local secret hygiene without ever printing secret values.
// Checks .env is not tracked, has owner-only permissions, has no service-role
// key/secret entry (raw or JWT service_role claim), and examples are clean.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const root = process.cwd()
const failures = []

function parseEnv(file) {
  const entries = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed)
    if (match) entries.push({ key: match[1], value: match[2].replace(/^['"]|['"]$/g, '') })
  }
  return entries
}

function isServiceRoleJwt(value) {
  if (!value.startsWith('eyJ') || value.split('.').length < 2) return false
  try {
    const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8'))
    return payload?.role === 'service_role'
  } catch {
    return false
  }
}

function checkEnvFile(file, { requiredSingleKey = false, requirePrivate = false } = {}) {
  if (!existsSync(file)) return
  const stat = statSync(file)
  if (requirePrivate && (stat.mode & 0o077) !== 0) {
    failures.push(`${path.basename(file)} permissions are too broad (${(stat.mode & 0o777).toString(8)}); expected 0600/0400.`)
  }
  for (const { key, value } of parseEnv(file)) {
    if (/SERVICE_ROLE|SERVICE_KEY|SECRET/i.test(key)) {
      failures.push(`${path.basename(file)} contains a server-secret key name (${key}); remove it from client env.`)
    }
    if (value.includes('sb_secret_') || isServiceRoleJwt(value)) {
      failures.push(`${path.basename(file)} contains a service-role secret value in ${key}.`)
    }
  }
  if (requiredSingleKey) {
    const keys = parseEnv(file).map(entry => entry.key)
    const allowed = new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'])
    const unexpected = keys.filter(key => !allowed.has(key))
    if (unexpected.length > 0) {
      failures.push(`${path.basename(file)} contains unexpected key(s): ${unexpected.join(', ')}`)
    }
  }
}

// Don't fail local/CI runs merely because a developer has no .env file.
checkEnvFile(path.join(root, '.env'), { requiredSingleKey: true, requirePrivate: true })
checkEnvFile(path.join(root, '.env.example'))
checkEnvFile(path.join(root, '.env.local'), { requiredSingleKey: true, requirePrivate: true })

if (existsSync(path.join(root, '.env'))) {
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '.env'], { cwd: root, stdio: 'ignore' })
  if (tracked.status === 0) failures.push('.env is tracked by git; remove it from the index and rotate exposed keys.')
}

const gitignore = path.join(root, '.gitignore')
if (existsSync(gitignore)) {
  const ignoresEnv = readFileSync(gitignore, 'utf8').split('\n').some(line => line.trim() === '.env' || line.trim() === '.env*')
  if (!ignoresEnv) failures.push('.gitignore does not ignore .env.')
} else {
  failures.push('.gitignore is missing.')
}

if (failures.length > 0) {
  console.error('Local secret hygiene check failed:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log('Local secret hygiene check passed (no service-role key, owner-only permissions, .env ignored).')
