#!/usr/bin/env node
// Verifies the built dist/_headers still has the boot-script CSP hashes and
// required security headers after vite build.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import ts from 'typescript'

const source = readFileSync(join(process.cwd(), 'src', 'lib', 'snapshotBoot.ts'), 'utf8')
// Transpile the real module instead of regex-matching the source so template
// literal escapes (\\u0000, \\/, …) hash the exact strings inlined into HTML.
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const scripts = [mod.THEME_BOOT_SCRIPT, mod.SNAPSHOT_BOOT_SCRIPT].filter(value => typeof value === 'string')
if (scripts.length !== 2) {
  throw new Error(`Expected 2 inline boot scripts, found ${scripts.length}`)
}

const headers = readFileSync(join(process.cwd(), 'dist', '_headers'), 'utf8')
for (const script of scripts) {
  const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`
  if (!headers.includes(hash)) throw new Error(`dist/_headers is missing CSP hash ${hash}`)
}
for (const header of [
  'Content-Security-Policy:',
  'Strict-Transport-Security:',
  'X-Frame-Options: DENY',
  'Cross-Origin-Opener-Policy: same-origin',
  'X-Content-Type-Options: nosniff',
]) {
  if (!headers.includes(header)) throw new Error(`dist/_headers is missing ${header}`)
}
console.log('Built security headers verified.')
