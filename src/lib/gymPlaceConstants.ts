// ─── Gym place constants/shared primitives (Phase 3C) ────────────────────────
// Tiny module safe to keep in the initial chunk; the validation/model code lives
// in gymPlaceModel.ts so lazy screens/validators share it instead of inlining it.

export const MAX_GYM_PLACES = 20
export const GYM_PLACE_LIMITS = {
  name: 60,
  equipment: 20,
  plates: 50,
  dumbbells: 100,
  value: 500,
} as const

export const GYM_PLACE_CACHE_KEY = 'gym:places'
export const GYM_PLACE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function cleanNumberList(values: readonly number[]): number[] {
  return [...new Set(values.filter(value => Number.isFinite(value) && value > 0 && value <= GYM_PLACE_LIMITS.value))]
    .map(value => Math.round(value * 1000) / 1000)
    .sort((a, b) => b - a)
}
