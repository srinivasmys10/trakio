import { describe, expect, it } from 'vitest'
import { formatKm, layoutNotes, motifFor, notePitch, noteShape, noteTone, ribbonShape, soundedCount } from './model'
import type { CadenceSlotLike } from './model'

const slot = (id: number, done: boolean, sets: number, type: CadenceSlotLike['exercise']['exerciseType'], muscles: CadenceSlotLike['exercise']['muscles']): CadenceSlotLike => ({
  id, done, sets, exercise: { exerciseType: type, muscles },
})

describe('Cadence notation model', () => {
  it('maps exercise types and muscles to shapes, tones and staff pitch', () => {
    expect(noteShape('lower_body')).toBe('square')
    expect(noteShape('core')).toBe('triangle')
    expect(noteTone('cardio', ['cardio'])).toBe('violet')
    expect(notePitch(['quads'])).toBe(0)
    expect(notePitch(['cardio'])).toBe(6)
    expect(notePitch([])).toBe(3)
  })

  it('lays notes out across the measure with done state and height from pitch', () => {
    const notes = layoutNotes([
      slot(1, true, 3, 'lower_body', ['quads']),
      slot(2, false, 2, 'upper_body', ['chest']),
      slot(3, false, 4, 'cardio', ['cardio']),
    ])
    expect(notes).toHaveLength(3)
    expect(notes[0].xPct).toBeLessThan(notes[1].xPct)
    expect(notes[1].xPct).toBeLessThan(notes[2].xPct)
    expect(notes[0].yPct).toBeGreaterThan(notes[2].yPct)
    expect(notes[0].done).toBe(true)
    expect(notes[0].shape).toBe('square')
    expect(notes.map(note => note.slotId)).toEqual([1, 2, 3])
    expect(layoutNotes([slot(9, false, 1, 'core', ['core'])])[0].xPct).toBe(50)
    expect(layoutNotes([])).toEqual([])
  })

  it('builds ribbons from distance and pace, and returns null when unmeasured', () => {
    expect(ribbonShape([])).toBeNull()
    expect(ribbonShape([{ distanceM: null, durationS: null }])).toBeNull()
    const short = ribbonShape([{ distanceM: 3000, durationS: 1000 }])
    const long = ribbonShape([{ distanceM: 16000, durationS: 4600 }])
    expect(short).not.toBeNull()
    expect(long).not.toBeNull()
    if (!short || !long) return
    expect(short.path.startsWith('M')).toBe(true)
    expect(long.xEnd).toBeGreaterThan(short.xEnd)
    expect(long.strokeWidth).toBeGreaterThan(short.strokeWidth)
    expect(long.waves).toBeGreaterThan(short.waves)
    expect(short.km).toBeCloseTo(3)
    expect(short.paceSecPerKm).toBeCloseTo(1000 / 3)
    const fast = ribbonShape([{ distanceM: 5000, durationS: 1250 }])
    const slow = ribbonShape([{ distanceM: 5000, durationS: 2000 }])
    expect(fast?.amplitude ?? 0).toBeGreaterThan(slow?.amplitude ?? 0)
  })

  it('creates a deterministic motif and formats distances', () => {
    const ex = { id: 27, exerciseType: 'upper_body' as const, muscles: ['chest'] as const }
    const first = motifFor(ex)
    expect(first).toEqual(motifFor({ ...ex }))
    expect(first.length).toBeGreaterThanOrEqual(4)
    expect(first.length).toBeLessThanOrEqual(6)
    expect(first[0].shape).toBe('diamond')
    expect(first.every(note => note.x >= 0 && note.x <= 100)).toBe(true)
    expect(soundedCount([{ done: true }, { done: false }, { done: true }])).toBe(2)
    expect(formatKm(5200)).toBe('5.2 km')
    expect(formatKm(null)).toBe('')
  })
})
