import { describe, expect, it } from 'vitest'
import { MAX_GYM_PLACES } from './gymPlaceConstants'
import {
  formatGymNumberList, newGymPlaceId, parseBarWeight, parseGymNumberList, placeEquipmentLabel,
  sanitizeGymPlaceInput, validateGymPlaceInput,
} from './gymPlaceModel'
import { exerciseMatchesPlace, filterExercisesByPlace } from './gymPlaceFilters'
import { calculatePlatesForPlace, plateConfigForPlace, warmupIncrementForPlace } from './gymPlaces'
import type { ExerciseLibraryItem, GymPlace, GymPlaceInput } from '../types'

const PLACE_ID = '11111111-1111-4111-8111-111111111111'

function place(overrides: Partial<GymPlaceInput> = {}): GymPlaceInput {
  return {
    id: PLACE_ID,
    name: 'Home gym',
    equipment: ['barbell', 'dumbbell'],
    plates: [20, 10, 5, 2.5],
    barKg: 20,
    dumbbellsKg: [10, 20, 30],
    ...overrides,
  }
}

function exercise(overrides: Partial<ExerciseLibraryItem>): ExerciseLibraryItem {
  return {
    id: 1,
    name: 'Bench Press',
    description: '',
    exercise_type: 'upper_body',
    impact_areas: [],
    default_sets: 3,
    default_reps: '10',
    sort_order: 0,
    created_by: null,
    created_at: '',
    ...overrides,
  }
}

describe('gym place validation and parsing', () => {
  it('validates and sanitizes names, equipment, plates, bar and dumbbells', () => {
    expect(validateGymPlaceInput(place())).toBeNull()
    const clean = sanitizeGymPlaceInput(place({
      name: '  Home   gym  ',
      equipment: ['Dumbbell', 'barbell', 'barbell'],
      plates: [5, 20, 10, 2.5, 20],
      dumbbellsKg: [30, 10, 10, 20],
      barKg: 20.12345,
    }))
    expect(clean.name).toBe('Home gym')
    expect(clean.equipment).toEqual(['dumbbell', 'barbell'])
    expect(clean.plates).toEqual([20, 10, 5, 2.5])
    expect(clean.dumbbellsKg).toEqual([10, 20, 30])
    expect(clean.barKg).toBe(20.123)

    expect(validateGymPlaceInput(place({ name: '   ' }))).toContain('name')
    expect(validateGymPlaceInput(place({ name: 'x'.repeat(61) }))).toContain('60')
    expect(validateGymPlaceInput(place({ id: 'bad' }))).toContain('id')
    expect(validateGymPlaceInput(place({ equipment: ['spaceship'] }))).toContain('equipment')
    expect(validateGymPlaceInput(place({ plates: [-1] }))).toContain('Plates')
    expect(validateGymPlaceInput(place({ plates: [501] }))).toContain('Plate')
    expect(validateGymPlaceInput(place({ barKg: -1 }))).toContain('Bar')
    expect(validateGymPlaceInput(place({ barKg: null }))).toBeNull()
    expect(validateGymPlaceInput(place({ dumbbellsKg: [0] }))).toContain('Dumbbell')
    expect(validateGymPlaceInput(place({ plates: Array.from({ length: 51 }, (_, i) => i + 1) }))).toContain('50')
  })

  it('parses free-text weight lists and bar weights safely', () => {
    expect(parseGymNumberList('25, 20 15\n10', { label: 'plates', maxItems: 50 }))
      .toEqual({ ok: true, values: [25, 20, 15, 10] })
    expect(parseGymNumberList('', { label: 'dumbbell weights', maxItems: 100 })).toEqual({ ok: true, values: [] })
    expect(parseGymNumberList('25, nope', { label: 'plates', maxItems: 50 })).toMatchObject({ ok: false })
    expect(parseGymNumberList('-5', { label: 'plates', maxItems: 50 })).toMatchObject({ ok: false })
    expect(parseGymNumberList('1,2,3', { label: 'plates', maxItems: 2 })).toMatchObject({ ok: false })
    expect(parseBarWeight('')).toEqual({ ok: true, value: null })
    expect(parseBarWeight('20')).toEqual({ ok: true, value: 20 })
    expect(parseBarWeight('twenty')).toMatchObject({ ok: false })
    expect(parseBarWeight('501')).toMatchObject({ ok: false })
    expect(formatGymNumberList([25, 2.5, 1.25])).toBe('25, 2.5, 1.25')
    expect(newGymPlaceId()).toMatch(/^[0-9a-f-]{36}$/i)
    expect(MAX_GYM_PLACES).toBe(20)
    expect(placeEquipmentLabel({ equipment: ['barbell', 'cable'] })).toBe('Barbell, Cable')
    expect(placeEquipmentLabel({ equipment: [] })).toBe('No equipment listed')
  })
})

describe('place exercise filters', () => {
  const gym: GymPlace = { ...place(), id: PLACE_ID }

  it('never hides exercises with missing equipment unless strict filtering is explicit', () => {
    const exercises = [
      exercise({ id: 1, name: 'Barbell bench', equipment: ['barbell'] }),
      exercise({ id: 2, name: 'Machine row', equipment: ['machine'] }),
      exercise({ id: 3, name: 'Legacy stretch' }),
    ]
    expect(filterExercisesByPlace(exercises, gym).map(ex => ex.id)).toEqual([1, 3])
    expect(filterExercisesByPlace(exercises, gym, { strict: true }).map(ex => ex.id)).toEqual([1])
    expect(exerciseMatchesPlace(exercises[2], gym)).toBe(true)
    expect(exerciseMatchesPlace(exercises[2], gym, { strict: true })).toBe(false)
    // A place with no equipment listed or no place selected leaves everything visible.
    expect(filterExercisesByPlace(exercises, { ...gym, equipment: [] })).toHaveLength(3)
    expect(filterExercisesByPlace(exercises, null)).toHaveLength(3)
  })
})

describe('place plate and warm-up helpers', () => {
  const gym: GymPlace = { ...place(), id: PLACE_ID, plates: [25, 10, 5, 2.5], barKg: 15 }

  it('uses place bar and plates when present, falling back to defaults when absent', () => {
    const config = plateConfigForPlace(gym)
    expect(config).toMatchObject({ barKg: 15, platesKg: [25, 10, 5, 2.5], usesPlace: true })
    const result = calculatePlatesForPlace(100, gym)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.barKg).toBe(15)
    expect(result.value.loadedKg).toBe(100)
    expect(result.value.perSide).toEqual([
      { plateKg: 25, count: 1 },
      { plateKg: 10, count: 1 },
      { plateKg: 5, count: 1 },
      { plateKg: 2.5, count: 1 },
    ])
    const fallback = calculatePlatesForPlace(100, { barKg: null, plates: [] }, 20, [25, 20, 15, 10, 5, 2.5, 1.25])
    expect(fallback.ok).toBe(true)
    if (fallback.ok) expect(fallback.value.barKg).toBe(20)
    expect(plateConfigForPlace({ barKg: null, plates: [] }).barKg).toBe(20)
    expect(warmupIncrementForPlace(gym)).toBe(5)
    expect(warmupIncrementForPlace({ plates: [] })).toBe(2.5)
  })
})

describe('gym place mutation validation', () => {
  it('accepts valid payloads and rejects malformed queued ones', async () => {
    const { validateMutationPayload } = await import('./offline/mutationValidation')
    expect(validateMutationPayload('gym.place.save', {
      id: PLACE_ID,
      name: 'Home gym',
      equipment: ['barbell'],
      plates: [20, 10],
      bar_kg: 20,
      dumbbells_kg: [10],
    })).toBeNull()
    expect(validateMutationPayload('gym.place.save', {
      id: PLACE_ID,
      name: 'Home gym',
      equipment: ['barbell'],
      plates: [-5],
      bar_kg: 20,
      dumbbells_kg: [],
    })).toMatch(/invalid gym place/)
    expect(validateMutationPayload('gym.place.save', {
      id: 'not-a-uuid',
      name: 'Home gym',
      equipment: [],
      plates: [],
      bar_kg: null,
      dumbbells_kg: [],
    })).toMatch(/invalid gym place/)
    expect(validateMutationPayload('gym.place.delete', { id: PLACE_ID })).toBeNull()
    expect(validateMutationPayload('gym.place.delete', { id: 'bad' })).toMatch(/invalid gym place delete/)
  })
})
