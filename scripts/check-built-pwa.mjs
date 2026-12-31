#!/usr/bin/env node
// Verifies the built PWA manifest, linked icons and service-worker precache.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dist = join(process.cwd(), 'dist')
const manifestPath = join(dist, 'manifest.webmanifest')
if (!existsSync(manifestPath)) throw new Error('dist/manifest.webmanifest is missing')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
for (const field of ['name', 'short_name', 'start_url', 'display']) {
  if (!manifest[field]) throw new Error(`manifest.webmanifest is missing ${field}`)
}
for (const icon of manifest.icons ?? []) {
  const file = join(dist, String(icon.src).replace(/^\//, ''))
  if (!existsSync(file)) throw new Error(`Manifest icon missing from dist: ${icon.src}`)
}
const html = readFileSync(join(dist, 'index.html'), 'utf8')
if (!html.includes('rel="manifest"')) throw new Error('dist/index.html does not link the manifest')
const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
if (!sw.includes('"/manifest.webmanifest"')) throw new Error('service worker precache is missing /manifest.webmanifest')
for (const icon of manifest.icons ?? []) {
  if (!sw.includes(JSON.stringify(String(icon.src)))) {
    throw new Error(`service worker precache is missing ${icon.src}`)
  }
}
console.log('Built PWA manifest and precache verified.')
