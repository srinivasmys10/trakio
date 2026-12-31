import type { ExerciseLibraryItem, GymPlace } from '../types'

// ─── Pure gym-place filters (Phase 3C) ───────────────────────────────────────
// Kept separate from gymPlaces.ts so the always-loaded library/builder screens
// don't pull the network/offline write layer into the initial bundle.

export interface PlaceFilterOptions {
  /**
   * Explicit strict mode: hide exercises without equipment metadata and any
   * whose equipment does not intersect the place. Off by default so missing
   * metadata never hides the whole library.
   */
  strict?: boolean
}

/** True when an exercise can be done with the place's listed equipment. */
export function exerciseMatchesPlace(
  exercise: Partial<ExerciseLibraryItem>,
  place: Pick<GymPlace, 'equipment'> | null | undefined,
  options: PlaceFilterOptions = {},
): boolean {
  if (!place || place.equipment.length === 0) return true
  const equipment = (exercise.equipment ?? []).map(item => item.toLowerCase())
  if (equipment.length === 0) return !options.strict
  const available = new Set(place.equipment.map(item => item.toLowerCase()))
  return equipment.some(item => available.has(item))
}

/** Filters exercises for a place without hiding unlabelled exercises unless strict. */
export function filterExercisesByPlace<T extends Partial<ExerciseLibraryItem>>(
  exercises: readonly T[],
  place: Pick<GymPlace, 'equipment'> | null | undefined,
  options: PlaceFilterOptions = {},
): T[] {
  if (!place || place.equipment.length === 0) return [...exercises]
  return exercises.filter(exercise => exerciseMatchesPlace(exercise, place, options))
}
