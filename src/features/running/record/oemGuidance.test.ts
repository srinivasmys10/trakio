import { describe, expect, it } from 'vitest'
import { batteryWarning, oemFamily, oemGuidance } from './oemGuidance'
import { locationOffNote, recordingProblem } from './recordModel'

describe('oemGuidance', () => {
  it.each([
    ['samsung', 'samsung'], ['Xiaomi', 'xiaomi'], ['Redmi', 'xiaomi'], ['POCO', 'xiaomi'], ['OnePlus', 'oneplus_oppo'],
    ['OPPO', 'oneplus_oppo'], ['realme', 'oneplus_oppo'], ['HUAWEI', 'huawei'], ['HONOR', 'huawei'], ['vivo', 'vivo'],
    ['Google', 'google'], ['Fairphone', 'other'], [undefined, 'other'],
  ])('maps %s to %s', (manufacturer: string | undefined, family: string) => {
    expect(oemFamily(manufacturer)).toBe(family)
  })

  it('gives every family at least one step, all marked unverified until M6 R6', () => {
    for (const m of ['samsung', 'xiaomi', 'oneplus', 'huawei', 'vivo', 'google', 'other']) {
      const g = oemGuidance(m)
      expect(g.steps.length).toBeGreaterThan(0)
      expect(g.verified).toBe(false)
    }
  })
})

describe('batteryWarning', () => {
  it('warns strongly when battery use is Restricted, on any phone', () => {
    const w = batteryWarning({ backgroundRestricted: true, ignoringBatteryOptimizations: true, manufacturer: 'Google' })
    expect(w?.severity).toBe('restricted')
    expect(w?.guidance.family).toBe('google')
  })

  it('hints on aggressive brands that still optimise battery', () => {
    const w = batteryWarning({ ignoringBatteryOptimizations: false, manufacturer: 'Xiaomi' })
    expect(w?.severity).toBe('optimised')
    expect(w?.body).toMatch(/^Xiaomi, Redmi or POCO phones/)
  })

  it('stays quiet on a Pixel with default optimisation (the foreground service is enough there)', () => {
    expect(batteryWarning({ ignoringBatteryOptimizations: false, manufacturer: 'Google' })).toBeNull()
    expect(batteryWarning({ ignoringBatteryOptimizations: true, manufacturer: 'samsung' })).toBeNull()
    expect(batteryWarning(null)).toBeNull()
  })
})

describe('Location switched off', () => {
  it('blocks starting and explains how to fix it', () => {
    expect(recordingProblem(null, 'off', false)?.title).toBe('Location is switched off')
  })

  it('shows a note while recording', () => {
    expect(locationOffNote('off')).toMatch(/isn’t counted/)
    expect(locationOffNote(null)).toBeNull()
    expect(locationOffNote('unavailable')).toMatch(/stopped unexpectedly/)
  })
})
