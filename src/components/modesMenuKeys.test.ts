import { describe, expect, it } from 'vitest'
import { menuNavigationIndex, menuTypeaheadIndex } from './modesMenuKeys'

const labels = ['Arcade Quest', 'Paper Ledger', 'Body Atlas', 'Bike Block', 'Kinetic Pop', 'Camp Eight']

describe('ModesMenu keyboard helpers', () => {
  it('moves through items with wrapping, Home and End', () => {
    expect(menuNavigationIndex('ArrowDown', 0, 6)).toBe(1)
    expect(menuNavigationIndex('ArrowDown', 5, 6)).toBe(0)
    expect(menuNavigationIndex('ArrowUp', 0, 6)).toBe(5)
    expect(menuNavigationIndex('ArrowUp', 3, 6)).toBe(2)
    expect(menuNavigationIndex('Home', 4, 6)).toBe(0)
    expect(menuNavigationIndex('End', 1, 6)).toBe(5)
    expect(menuNavigationIndex('Enter', 2, 6)).toBeNull()
    expect(menuNavigationIndex('ArrowDown', 0, 0)).toBeNull()
  })

  it('jumps to a label by typing, case-insensitively and from the current item', () => {
    expect(menuTypeaheadIndex(labels, 'p', 0)).toBe(1)
    expect(menuTypeaheadIndex(labels, 'b', 0)).toBe(2)
    expect(menuTypeaheadIndex(labels, 'bo', 0)).toBe(2)
    expect(menuTypeaheadIndex(labels, 'bi', 0)).toBe(3)
    expect(menuTypeaheadIndex(labels, 'k', 0)).toBe(4)
    expect(menuTypeaheadIndex(labels, 'zz', 0)).toBe(-1)
    expect(menuTypeaheadIndex([], 'a', 0)).toBe(-1)
  })

  it('cycles through items sharing a repeated first character', () => {
    expect(menuTypeaheadIndex(labels, 'B', 0)).toBe(2)
    expect(menuTypeaheadIndex(labels, 'b', 2)).toBe(2)
    expect(menuTypeaheadIndex(labels, 'BB', 2)).toBe(3)
    expect(menuTypeaheadIndex(labels, 'bbb', 3)).toBe(2)
  })
})
