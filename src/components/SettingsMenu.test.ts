import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SettingsMenu from './SettingsMenu'
import settingsSource from './SettingsMenu.tsx?raw'
import appSource from '../App.tsx?raw'

describe('SettingsMenu', () => {
  it('renders a header trigger with accessible popup attributes', () => {
    const html = renderToString(createElement(SettingsMenu))
    expect(html).toContain('aria-label="Settings"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Play replay full screen')
  })

  it('contains the Replay section switch and dialog keyboard/outside handling', () => {
    expect(settingsSource).toContain('Play replay full screen')
    expect(settingsSource).toContain('role="switch"')
    expect(settingsSource).toContain('readReplayFullscreen')
    expect(settingsSource).toContain('writeReplayFullscreen')
    expect(settingsSource).toContain('role="dialog"')
    expect(settingsSource).toContain("event.key === 'Escape'")
    expect(settingsSource).toContain("document.addEventListener('pointerdown'")
    expect(settingsSource).toContain('buttonRef.current?.focus()')
    expect(settingsSource).toContain('Saved on this device.')
  })

  it('links to Features & changelog from inside the Settings panel', () => {
    expect(settingsSource).toContain('to="/features"')
    expect(settingsSource).toContain('Features & changelog')
    expect(settingsSource).toContain('Request features and catch up on every Trakio release.')
    expect(settingsSource).toContain('className="settings-menu__link"')
  })

  it('keeps Features out of the primary navigation while preserving its route', () => {
    const navStart = appSource.indexOf('const NAV_FEATURES')
    const navEnd = appSource.indexOf('const FEATURES_PAGE')
    expect(navStart).toBeGreaterThan(-1)
    expect(navEnd).toBeGreaterThan(navStart)
    expect(appSource.slice(navStart, navEnd)).not.toContain("id: 'features'")
    expect(appSource).toContain("const AUTH_NAV: NavItem[] = NAV_FEATURES.map")
    expect(appSource).toContain('<Route path="/features/*" element={<Features />} />')
  })

  it('is mounted as its own control in the standard app header', () => {
    expect(appSource).toContain("import SettingsMenu from './components/SettingsMenu'")
    expect(appSource).toContain('<SettingsMenu />')
    expect(appSource.indexOf('<SettingsMenu />')).toBeLessThan(appSource.indexOf('<UserMenu'))
  })
})
