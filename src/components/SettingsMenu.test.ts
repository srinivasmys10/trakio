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
    expect(html).toContain('Request a feature')
    expect(html).toContain('Submit request')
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

  it('opens feature requests and links to Features & changelog from inside the Settings panel', () => {
    expect(settingsSource).toContain('to="/features"')
    expect(settingsSource).toContain('Features & changelog')
    expect(settingsSource).toContain('See what’s shipped and what others have asked for.')
    expect(settingsSource).toContain('className="settings-menu__link"')
    expect(settingsSource).toContain('Request a feature')
    expect(settingsSource).toContain('Tell us what you’d like Trakio to do next.')
    expect(settingsSource).toContain('className="settings-menu__action"')
    expect(settingsSource).toContain('aria-haspopup="dialog"')
    expect(settingsSource).toContain('onClick={openRequestFeature}')
  })

  it('closes Settings to show the request dialog, restores focus and toasts on submit', () => {
    expect(settingsSource).toContain('const openRequestFeature = () => {')
    expect(settingsSource).toContain('close(false)')
    expect(settingsSource).toContain('setRequestOpen(true)')
    expect(settingsSource).toContain('requestAnimationFrame(() => buttonRef.current?.focus())')
    expect(settingsSource).toContain("title: 'Feature request sent'")
    expect(settingsSource).toContain('RequestFeatureDialog')
    expect(settingsSource).toContain("from './toastContext'")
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

  it('keeps strength inside the Workout hub instead of a separate settings row', () => {
    expect(settingsSource).not.toContain('to="/strength"')
    expect(settingsSource).not.toContain('Strength workouts')
    expect(appSource).toContain('<Route path="/strength" element={<Navigate to="/workout?tab=strength" replace />} />')
  })

  it('is mounted as its own control in the standard app header', () => {
    expect(appSource).toContain("import SettingsMenu from './components/SettingsMenu'")
    expect(appSource).toContain('<SettingsMenu />')
    expect(appSource.indexOf('<SettingsMenu />')).toBeLessThan(appSource.indexOf('<UserMenu'))
  })
})
