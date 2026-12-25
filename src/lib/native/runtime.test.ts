import { describe, expect, it } from 'vitest'
import { SystemBarsStyle } from '@capacitor/core'
import { KeyboardStyle } from '@capacitor/keyboard'
import {
  backgroundTone, keyboardStyleForTone, statusBarStyleForTone,
} from './runtime'

describe('native theme chrome', () => {
  it('derives light/dark chrome from theme-color with a data-theme fallback', () => {
    expect(backgroundTone('#eef0e8')).toBe('light')
    expect(backgroundTone('#FFFFFF')).toBe('light')
    expect(backgroundTone('#000000')).toBe('dark')
    expect(backgroundTone('#0b0b0b')).toBe('dark')
    expect(backgroundTone('#fff', 'dark')).toBe('light')
    expect(backgroundTone('', 'light')).toBe('light')
    expect(backgroundTone('not-a-color', 'light')).toBe('light')
    expect(backgroundTone(null, null)).toBe('dark')
  })

  it('maps tone to correct status bar and keyboard styles', () => {
    expect(statusBarStyleForTone('light')).toBe(SystemBarsStyle.Light)
    expect(statusBarStyleForTone('dark')).toBe(SystemBarsStyle.Dark)
    expect(keyboardStyleForTone('light')).toBe(KeyboardStyle.Light)
    expect(keyboardStyleForTone('dark')).toBe(KeyboardStyle.Dark)
  })
})
