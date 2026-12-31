import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()

describe('PWA manifest', () => {
  it('is linked from index.html and ships valid 192/512 icons', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8')
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'))
    expect(manifest).toMatchObject({
      name: expect.any(String),
      short_name: expect.any(String),
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#0A1210',
      background_color: '#0A1210',
    })
    const sizes = new Set(manifest.icons.map((icon: { sizes: string }) => icon.sizes))
    expect(sizes.has('192x192')).toBe(true)
    expect(sizes.has('512x512')).toBe(true)
    expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true)
    for (const icon of manifest.icons as Array<{ src: string }>) {
      expect(existsSync(join(root, 'public', icon.src.replace(/^\//, '')))).toBe(true)
    }
  })
})
