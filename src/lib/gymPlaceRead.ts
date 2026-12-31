import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { isConnectivityError } from './errors'
import { runDb } from './db'
import { getCachedValue, isBrowserOffline, setCachedValue } from './offline/readCache'
import type { GymPlace } from '../types'
import type { GymPlaceRow } from '../types/rows'
import { GYM_PLACE_CACHE_KEY, cleanNumberList } from './gymPlaceConstants'

// ─── Gym place read/cache layer (Phase 3C) ───────────────────────────────────
// Network-first reads with an offline cache, split from the write/replay layer
// so library/builder screens can read places without bundling queue/replay code.

export function rowToGymPlace(row: GymPlaceRow): GymPlace {
  const rawPlates = Array.isArray(row.plates) ? row.plates : []
  const plates = rawPlates.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0)
  const dumbbells = Array.isArray(row.dumbbells_kg)
    ? row.dumbbells_kg.map(Number).filter(value => Number.isFinite(value) && value > 0)
    : []
  return {
    id: row.id,
    name: row.name,
    equipment: Array.isArray(row.equipment) ? row.equipment.filter((v): v is string => typeof v === 'string') : [],
    plates: cleanNumberList(plates),
    barKg: row.bar_kg === null || row.bar_kg === undefined ? null : Number(row.bar_kg),
    dumbbellsKg: cleanNumberList(dumbbells).sort((a, b) => a - b),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function sortPlaces(places: readonly GymPlace[]): GymPlace[] {
  return [...places].sort((a, b) =>
    (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export async function getCachedGymPlaces(userId: string): Promise<GymPlace[] | null> {
  return getCachedValue<GymPlace[]>(userId, GYM_PLACE_CACHE_KEY)
}

export async function saveCachedGymPlaces(userId: string, places: readonly GymPlace[]): Promise<void> {
  await setCachedValue(userId, GYM_PLACE_CACHE_KEY, sortPlaces(places))
}

export function emitGymPlacesChanged(userId?: string): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('trakio:gym-places-changed', { detail: { userId: userId ?? null } }))
  } catch {
    /* ignore */
  }
}

async function fetchAllPlaces(): Promise<GymPlace[]> {
  const rows = await runDb<GymPlaceRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('gym_places')
        .select('*')
        .order('created_at', { ascending: true })
        .limit(100)
      return { data: (data as GymPlaceRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load your gym places. Please try again.' },
  )
  return sortPlaces((rows ?? []).map(rowToGymPlace))
}

/** Loads gym places network-first, merging pending local rows when offline. */
export async function loadGymPlaces(): Promise<GymPlace[]> {
  const userId = await getAuthUserId()
  const cached = await getCachedGymPlaces(userId)
  if (isBrowserOffline() && cached !== null) return cached
  try {
    const fresh = await fetchAllPlaces()
    const pending = (cached ?? []).filter(item => item.pending)
    const merged = sortPlaces([
      ...fresh.filter(item => !pending.some(local => local.id === item.id)),
      ...pending,
    ])
    await saveCachedGymPlaces(userId, merged)
    return merged
  } catch (error) {
    if (cached !== null && isConnectivityError(error)) return cached
    throw error
  }
}
