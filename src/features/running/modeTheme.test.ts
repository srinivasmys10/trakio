import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MODE_THEMES } from '../../modes/modeThemes'
import { modeFromPathname, requestedMode, withModeQuery } from './modeQuery'
import { ModeThemeScope } from './modeTheme'
import { modeThemeStyle } from './modeThemeStyle'

const storage = new Map<string, string>()
const memory = {
  get length() { return storage.size },
  clear: () => storage.clear(),
  getItem: (key: string) => storage.get(key) ?? null,
  key: (index: number) => [...storage.keys()][index] ?? null,
  removeItem: (key: string) => { storage.delete(key) },
  setItem: (key: string, value: string) => { storage.set(key, value) },
}

afterEach(() => {
  storage.clear()
  vi.unstubAllGlobals()
})

describe('mode query helpers', () => {
  it('reads only known mode ids from ?mode=', () => {
    expect(requestedMode('?mode=cadence')).toBe('cadence')
    expect(requestedMode('?tab=runs&mode=relay')).toBe('relay')
    expect(requestedMode('?mode=not-a-mode')).toBeNull()
    expect(requestedMode('?mode=')).toBeNull()
    expect(requestedMode('')).toBeNull()
  })

  it('adds ?mode= while preserving other query parameters and the hash', () => {
    expect(withModeQuery('/record', 'camp')).toBe('/record?mode=camp')
    expect(withModeQuery('/runs/r1?tab=splits#charts', 'camp')).toBe('/runs/r1?tab=splits&mode=camp#charts')
    expect(withModeQuery('/runs/r1?mode=old', 'camp')).toBe('/runs/r1?mode=camp')
    expect(withModeQuery('/record', null)).toBe('/record')
  })

  it('detects the mode containing a pathname', () => {
    expect(modeFromPathname('/camp')).toBe('camp')
    expect(modeFromPathname('/camp/valley')).toBe('camp')
    expect(modeFromPathname('/record')).toBeNull()
    expect(modeFromPathname('/running')).toBeNull()
    expect(modeFromPathname('/not-a-mode/runs')).toBeNull()
  })
})

describe('ModeThemeScope', () => {
  it('maps a mode palette onto the shared page tokens for light and dark', () => {
    const light = modeThemeStyle('camp', 'light')
    expect(light['--bg' as keyof typeof light]).toBe(MODE_THEMES.camp.light.bg)
    expect(light['--surface' as keyof typeof light]).toBe(MODE_THEMES.camp.light.surface)
    expect(light['--bg-card' as keyof typeof light]).toBe(MODE_THEMES.camp.light.bgCard)
    expect(light['--green' as keyof typeof light]).toBe(MODE_THEMES.camp.light.accent)
    expect(light['--on-accent' as keyof typeof light]).toBe(MODE_THEMES.camp.light.onAccent)
    expect(light['--amber' as keyof typeof light]).toBe(MODE_THEMES.camp.light.amber)
    expect(light['--rd-btn-radius' as keyof typeof light]).toBe(MODE_THEMES.camp.light.btnRadius)
    expect(light.colorScheme).toBe('light')

    const dark = modeThemeStyle('camp', 'dark')
    expect(dark['--bg' as keyof typeof dark]).toBe(MODE_THEMES.camp.dark.bg)
    expect(dark['--green' as keyof typeof dark]).toBe(MODE_THEMES.camp.dark.accent)
    expect(dark.colorScheme).toBe('dark')
  })

  it('wraps children in a themed container only when a mode is given', () => {
    vi.stubGlobal('localStorage', memory)
    const plain = renderToString(createElement(ModeThemeScope, { mode: null, children: createElement('p', null, 'plain') }))
    expect(plain).toBe('<p>plain</p>')

    storage.set('run14k_theme', 'light')
    const themed = renderToString(createElement(ModeThemeScope, { mode: 'gauge', children: createElement('p', null, 'themed') }))
    expect(themed).toContain('data-rd-theme="gauge"')
    expect(themed).toContain('class="rd-theme"')
    expect(themed).toContain(MODE_THEMES.gauge.light.bg)
    expect(themed).toContain(MODE_THEMES.gauge.light.accent)
    expect(themed).not.toContain('data-mode')
  })
})
