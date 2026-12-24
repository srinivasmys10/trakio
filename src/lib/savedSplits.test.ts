import { describe, expect, it, vi } from 'vitest'
vi.mock('./supabase', () => ({ supabase: {}, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: vi.fn() }))
import { DEFAULT_SPLIT, SPLIT_PRESETS, splitFromPreset } from './weekSplit'
import {
  MAX_SAVED_SPLITS, matchingSaved, rowsToSaved, sameSplit, sortSaved, suggestSplitName, validateSplitName,
  type SavedSplit,
} from './savedSplits'

const ppl = splitFromPreset(SPLIT_PRESETS[1])
const saved: SavedSplit[] = [
  { id: 'a', name: 'Strength block', split: DEFAULT_SPLIT },
  { id: 'b', name: 'Race week', split: ppl },
]

describe('sameSplit and matchingSaved', () => {
  it('compares every day exactly', () => {
    expect(sameSplit(DEFAULT_SPLIT, splitFromPreset(SPLIT_PRESETS[0]))).toBe(true)
    expect(sameSplit(DEFAULT_SPLIT, { ...DEFAULT_SPLIT, Monday: { ...DEFAULT_SPLIT.Monday, count: 6 } })).toBe(false)
    expect(sameSplit(DEFAULT_SPLIT, { ...DEFAULT_SPLIT, Monday: { ...DEFAULT_SPLIT.Monday, focuses: ['upper_body', 'chest'] } })).toBe(false)
    expect(sameSplit(DEFAULT_SPLIT, { ...DEFAULT_SPLIT, Saturday: { ...DEFAULT_SPLIT.Saturday, enabled: true } })).toBe(false)
  })

  it('finds the saved split in use', () => {
    expect(matchingSaved(saved, ppl)?.id).toBe('b')
    expect(matchingSaved(saved, splitFromPreset(SPLIT_PRESETS[2]))).toBeNull()
  })
})

describe('validateSplitName', () => {
  it('needs a short name that is not taken, ignoring case and spaces', () => {
    expect(validateSplitName('  ', saved)).toBe('Give the split a name.')
    expect(validateSplitName('x'.repeat(41), saved)).toMatch(/40 characters/)
    expect(validateSplitName(' strength BLOCK ', saved)).toMatch(/already have/)
    expect(validateSplitName('Deload', saved)).toBeNull()
  })

  it('lets a split keep or change the case of its own name when renaming', () => {
    expect(validateSplitName('STRENGTH BLOCK', saved, 'a')).toBeNull()
    expect(validateSplitName('Race week', saved, 'a')).toMatch(/already have/)
  })

  it('stops new splits at the limit but still allows renames', () => {
    const many = Array.from({ length: MAX_SAVED_SPLITS }, (_, i) => ({ id: String(i), name: `S${i}`, split: DEFAULT_SPLIT }))
    expect(validateSplitName('Another', many)).toMatch(/up to 12/)
    expect(validateSplitName('Another', many, '0')).toBeNull()
  })
})

describe('suggestSplitName and sorting', () => {
  it('suggests a free name', () => {
    expect(suggestSplitName([])).toBe('My split')
    expect(suggestSplitName([{ id: '1', name: 'my split', split: DEFAULT_SPLIT }])).toBe('My split 2')
  })

  it('sorts by name, case-insensitively', () => {
    expect(sortSaved([saved[0], saved[1], { id: 'c', name: 'base', split: DEFAULT_SPLIT }]).map(s => s.name))
      .toEqual(['base', 'Race week', 'Strength block'])
  })

  it('reads rows and skips ones that no longer parse', () => {
    const rows = [
      { id: 'a', name: 'Strength block', days: DEFAULT_SPLIT as unknown as Record<string, unknown> },
      { id: 'z', name: 'Broken', days: { Monday: { enabled: true, focuses: ['nope'], count: 3 } } },
    ]
    expect(rowsToSaved(rows as never)).toEqual([{ id: 'a', name: 'Strength block', split: DEFAULT_SPLIT }])
  })
})
