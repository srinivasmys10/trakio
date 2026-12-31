import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { appError, isConnectivityError } from './errors'
import { runDb } from './db'
import { isBrowserOffline, patchCachedValue } from './offline/readCache'
import { queueOfflineMutation } from './offline/sync'
import { MUTATION_TYPES, type GymPlaceDeletePayload, type GymPlaceSavePayload } from './offline/mutationTypes'
import { replayMutation } from './offline/replay'
import type { OfflineMutation } from './offline/queue'
import { newMutationId } from './offline/queue'
import { calculatePlates, DEFAULT_BAR_KG, DEFAULT_BARBELL_PLATES_KG, type CalcResult, type PlateLoad } from './calculators'
import type { GymPlace, GymPlaceInput } from '../types'
import type { GymPlaceRow } from '../types/rows'
import { GYM_PLACE_CACHE_KEY, GYM_PLACE_UUID_PATTERN, MAX_GYM_PLACES, cleanNumberList } from './gymPlaceConstants'
import { emitGymPlacesChanged, getCachedGymPlaces, rowToGymPlace, sortPlaces } from './gymPlaceRead'
import { sanitizeGymPlaceInput, validateGymPlaceInput } from './gymPlaceModel'


// ─── Gym places: write/replay layer and calculator helpers (Phase 3C) ────────
// Mutating paths and plate/warm-up resolution. Read/filter/model helpers are
// re-exported here for existing callers and tests.


const DEFAULT_PLATES = [...DEFAULT_BARBELL_PLATES_KG]

export interface PlateConfig {
  barKg: number
  platesKg: number[]
  /** True when at least one value came from the place instead of the defaults. */
  usesPlace: boolean
}

/** Bar and plate set for a selected place, falling back to standard values. */
export function plateConfigForPlace(
  place: Pick<GymPlace, 'barKg' | 'plates'> | null | undefined,
  fallbackBarKg = DEFAULT_BAR_KG,
  fallbackPlates: readonly number[] = DEFAULT_PLATES,
): PlateConfig {
  const placePlates = place ? cleanNumberList(place.plates) : []
  const placeBar = place?.barKg ?? null
  const safeFallbackBar = Number.isFinite(fallbackBarKg) && fallbackBarKg >= 0 ? fallbackBarKg : DEFAULT_BAR_KG
  const safeFallbackPlates = cleanNumberList(fallbackPlates)
  const plates = placePlates.length > 0 ? placePlates : (safeFallbackPlates.length > 0 ? safeFallbackPlates : DEFAULT_PLATES)
  const barKg = placeBar !== null && Number.isFinite(placeBar) && placeBar >= 0 ? placeBar : safeFallbackBar
  return {
    barKg,
    platesKg: [...plates].sort((a, b) => b - a),
    usesPlace: !!place && ((placePlates.length > 0) || (placeBar !== null && Number.isFinite(placeBar))),
  }
}

/** Plate calculation using the selected place's plates and bar when configured. */
export function calculatePlatesForPlace(
  targetKg: number,
  place: Pick<GymPlace, 'barKg' | 'plates'> | null | undefined,
  fallbackBarKg = DEFAULT_BAR_KG,
  fallbackPlates: readonly number[] = DEFAULT_PLATES,
): CalcResult<PlateLoad> {
  const config = plateConfigForPlace(place, fallbackBarKg, fallbackPlates)
  return calculatePlates(targetKg, config.barKg, config.platesKg)
}

/** Smallest loading increment for warm-up rounding, or the fallback. */
export function warmupIncrementForPlace(
  place: Pick<GymPlace, 'plates'> | null | undefined,
  fallbackKg = 2.5,
): number {
  const plates = place ? cleanNumberList(place.plates) : []
  if (plates.length === 0) return fallbackKg
  const smallest = Math.min(...plates)
  const increment = Math.round(smallest * 2 * 1000) / 1000
  return increment > 0 ? increment : fallbackKg
}

async function patchPlacesCache(
  userId: string,
  update: (current: GymPlace[]) => GymPlace[],
): Promise<void> {
  await patchCachedValue<GymPlace[]>(userId, GYM_PLACE_CACHE_KEY, current => sortPlaces(update(current ?? [])))
}

function toPayload(input: GymPlaceInput): GymPlaceSavePayload {
  return {
    id: input.id,
    name: input.name,
    equipment: input.equipment,
    plates: input.plates,
    bar_kg: input.barKg,
    dumbbells_kg: input.dumbbellsKg,
  }
}

function placeFromPayload(input: GymPlaceInput, options: { pending?: boolean } = {}): GymPlace {
  const now = new Date().toISOString()
  return {
    id: input.id,
    name: input.name,
    equipment: input.equipment,
    plates: input.plates,
    barKg: input.barKg,
    dumbbellsKg: input.dumbbellsKg,
    createdAt: now,
    updatedAt: now,
    ...(options.pending ? { pending: true } : {}),
  }
}

async function queuePlaceSave(userId: string, input: GymPlaceInput): Promise<GymPlace> {
  const local = placeFromPayload(input, { pending: true })
  await patchPlacesCache(userId, current => {
    const existing = current.find(item => item.id === local.id)
    return existing ? [...current.map(item => item.id === local.id ? { ...existing, ...local, createdAt: existing.createdAt } : item)] : [...current, local]
  })
  await queueOfflineMutation(userId, MUTATION_TYPES.gymPlaceSave, toPayload(input))
  emitGymPlacesChanged(userId)
  return local
}

/** Creates or updates a gym place; offline writes queue and appear optimistically. */
export async function saveGymPlace(input: GymPlaceInput): Promise<GymPlace> {
  const validation = validateGymPlaceInput(input)
  if (validation) throw appError('validation', validation)
  const userId = await getAuthUserId()
  const normalized = sanitizeGymPlaceInput(input)

  if (isBrowserOffline()) return queuePlaceSave(userId, normalized)

  const cached = await getCachedGymPlaces(userId)
  if (cached && cached.length >= MAX_GYM_PLACES && !cached.some(item => item.id === normalized.id)) {
    throw appError('validation', `You can save up to ${MAX_GYM_PLACES} gym places.`)
  }

  const mutation: OfflineMutation = {
    id: newMutationId(),
    userId,
    type: MUTATION_TYPES.gymPlaceSave,
    payload: { ...toPayload(normalized) } satisfies GymPlaceSavePayload,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  }
  try {
    await replayMutation(userId, mutation)
    const latest = await getCachedGymPlaces(userId)
    return latest?.find(item => item.id === normalized.id) ?? placeFromPayload(normalized)
  } catch (error) {
    if (isConnectivityError(error)) return queuePlaceSave(userId, normalized)
    throw error
  }
}

async function queuePlaceDelete(userId: string, id: string): Promise<void> {
  await patchPlacesCache(userId, current => current.filter(item => item.id !== id))
  const payload: GymPlaceDeletePayload = { id }
  await queueOfflineMutation(userId, MUTATION_TYPES.gymPlaceDelete, payload)
  emitGymPlacesChanged(userId)
}

export async function deleteGymPlace(id: string): Promise<void> {
  if (!GYM_PLACE_UUID_PATTERN.test(id)) throw appError('validation', 'That gym place id is invalid.')
  const userId = await getAuthUserId()
  const cached = (await getCachedGymPlaces(userId)) ?? []
  const pending = cached.some(item => item.id === id && item.pending)

  if (isBrowserOffline()) {
    await queuePlaceDelete(userId, id)
    return
  }
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase.from('gym_places').delete().eq('id', id).eq('user_id', userId)
        return { data: null, error }
      },
      { fallback: 'Could not delete that gym place. Please try again.' },
    )
    await patchCachedValue<GymPlace[]>(userId, GYM_PLACE_CACHE_KEY, current =>
      current === null ? null : current.filter(item => item.id !== id))
    emitGymPlacesChanged(userId)
    if (pending) {
      const payload: GymPlaceDeletePayload = { id }
      await queueOfflineMutation(userId, MUTATION_TYPES.gymPlaceDelete, payload)
    }
  } catch (error) {
    if (!isConnectivityError(error)) throw error
    await queuePlaceDelete(userId, id)
  }
}

/** Helpers used by offline replay and export/restore tests. */
export async function saveGymPlaceFromReplay(userId: string, input: GymPlaceInput): Promise<GymPlace> {
  const normalized = sanitizeGymPlaceInput(input)
  const row = await runDb<GymPlaceRow>(
    async () => {
      const { data, error } = await supabase
        .from('gym_places')
        .upsert({
          id: normalized.id,
          user_id: userId,
          name: normalized.name,
          equipment: normalized.equipment,
          plates: normalized.plates,
          bar_kg: normalized.barKg,
          dumbbells_kg: normalized.dumbbellsKg,
        }, { onConflict: 'id' })
        .select('id, user_id, name, equipment, plates, bar_kg, dumbbells_kg, created_at, updated_at')
        .single()
      return { data: data as GymPlaceRow | null, error }
    },
    { fallback: 'Could not save that gym place. You may have reached the 20-place limit.', idempotent: true },
  )
  if (!row) throw appError('data', 'Could not save that gym place.')
  const saved = rowToGymPlace(row)
  await patchPlacesCache(userId, current => [...current.filter(item => item.id !== saved.id), saved])
  emitGymPlacesChanged(userId)
  return saved
}

export async function removeGymPlaceFromReplay(userId: string, id: string): Promise<void> {
  await runDb<null>(
    async () => {
      const { error } = await supabase.from('gym_places').delete().eq('id', id).eq('user_id', userId)
      return { data: null, error }
    },
    { fallback: 'Could not delete that gym place. Please try again.' },
  )
  await patchCachedValue<GymPlace[]>(userId, GYM_PLACE_CACHE_KEY, current =>
    current === null ? null : current.filter(item => item.id !== id))
  emitGymPlacesChanged(userId)
}

export type { GymPlace, GymPlaceInput }
