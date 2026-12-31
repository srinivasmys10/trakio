import { describe, expect, it } from 'vitest'
import { MODE_IDS, isModeId } from '../lib/modeIds'
import { MODES, MODE_SECTIONS, getMode, modeForPath, modePath, modeTargetForPath, sectionForPath } from './registry'

describe('mode registry', () => {
  it('defines every saved mode once, each with four distinct sections', () => {
    expect(MODES.map(mode => mode.id)).toEqual([...MODE_IDS])
    for (const mode of MODES) {
      expect(mode.base).toBe(`/${mode.id}`)
      expect(mode.segments.today).toBe('')
      const paths = MODE_SECTIONS.map(section => modePath(mode.id, section))
      expect(new Set(paths).size).toBe(4)
      for (const section of MODE_SECTIONS) {
        expect(mode.sectionLabels[section].length).toBeGreaterThan(0)
        expect(sectionForPath(mode, modePath(mode.id, section))).toBe(section)
      }
    }
  })

  it('validates mode ids', () => {
    expect(isModeId('paper')).toBe(true)
    expect(isModeId('classic')).toBe(false)
    expect(isModeId(null)).toBe(false)
  })

  it('finds the mode for a path without confusing look-alike routes', () => {
    expect(modeForPath('/paper/week')?.id).toBe('paper')
    expect(modeForPath('/arcade')?.id).toBe('arcade')
    expect(modeForPath('/paperwork')).toBeNull()
    expect(modeForPath('/workout')).toBeNull()
  })

  it('maps standard pages into the saved mode', () => {
    expect(modeTargetForPath('atlas', '/')).toBe('/atlas')
    expect(modeTargetForPath('atlas', '/workout')).toBe('/atlas')
    expect(modeTargetForPath('atlas', '/workout', '?tab=overview')).toBe('/atlas')
    expect(modeTargetForPath('atlas', '/workout', '?tab=plan&week=2026-12-21')).toBe('/atlas/week')
    expect(modeTargetForPath('kinetic', '/workout', '?tab=library')).toBe('/kinetic/library')
    expect(modeTargetForPath('atlas', '/workout', '?tab=strength')).toBeNull()
    expect(modeTargetForPath('blueprint', '/marathon/sub-3-30')).toBe('/blueprint/route')
    expect(modeTargetForPath('kinetic', '/running')).toBe('/kinetic/running')
    expect(modeTargetForPath('arcade', '/somewhere-else')).toBeNull()
    expect(modeTargetForPath('atlas', '/features')).toBeNull()
    expect(getMode('paper').label).toBe('Paper Ledger')
  })
})
