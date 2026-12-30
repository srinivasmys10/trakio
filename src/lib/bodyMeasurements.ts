import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { appError, isConnectivityError } from './errors'
import { runDb } from './db'
import { isBrowserOffline, getCachedValue, setCachedValue } from './offline/readCache'
import { queueOfflineMutation } from './offline/sync'
import { MUTATION_TYPES, type BodyMeasurementDeletePayload, type BodyMeasurementSavePayload } from './offline/mutationTypes'
import {
  isBodyMetric, isBodyMetricUnit, isBodySide, isValidIsoDate, metricCanonicalUnit, normalizeBodyNote,
  sortBodyMeasurements, validateBodyMeasurementInput,
} from './bodyMetrics'
import type { BodyMeasurement, BodyMeasurementInput, BodyMetric, BodyMetricUnit, BodySide } from '../types'
import type { BodyMeasurementRow } from '../types/rows'

// ─── Body measurements data layer (Phase 1D) ──────────────────────────────────
// Network-first reads with an offline cache; writes are optimistic and queued
// as idempotent mutations keyed by the client UUID. Stored values are always
// canonical (kg / cm / %); display conversion lives in bodyMetrics / useUnits.

const CACHE_KEY = 'body:measurements'
const PAGE_SIZE = 500
const MAX_PAGES = 20
const COLUMNS = 'id, measured_on, metric, value, secondary_value, unit, side, note, created_at'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Map a body_measurements row, normalizing legacy or malformed values safely. */
function rowToBodyMeasurement(row: BodyMeasurementRow): BodyMeasurement {
  const metric = isBodyMetric(row.metric) ? row.metric : 'bodyweight'
  const unit = isBodyMetricUnit(row.unit) ? row.unit : metricCanonicalUnit(metric)
  return {
    id: row.id,
    measured_on: row.measured_on,
    metric,
    value: Number(row.value),
    secondary_value: row.secondary_value === null ? null : Number(row.secondary_value),
    unit,
    side: isBodySide(row.side) ? row.side : null,
    note: row.note ?? null,
    created_at: row.created_at,
  }
}

export function bodyMeasurementsCacheKey(): string {
  return CACHE_KEY
}

export function newBodyMeasurementId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* fall through */
  }
  const hex = () => Math.floor(Math.random() * 16).toString(16)
  const block = (length: number) => Array.from({ length }, hex).join('')
  return `${block(8)}-${block(4)}-4${block(3)}-a${block(3)}-${block(12)}`
}

export async function getCachedBodyMeasurements(userId: string): Promise<BodyMeasurement[] | null> {
  return getCachedValue<BodyMeasurement[]>(userId, CACHE_KEY)
}

async function fetchAllMeasurements(): Promise<BodyMeasurement[]> {
  const rows: BodyMeasurement[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = page * PAGE_SIZE
    const pageRows = await runDb<BodyMeasurementRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('body_measurements')
          .select(COLUMNS)
          .order('measured_on', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1)
        return { data: (data as BodyMeasurementRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load your measurements. Please try again.' },
    )
    const mapped = (pageRows ?? []).map(rowToBodyMeasurement)
    rows.push(...mapped)
    if (mapped.length < PAGE_SIZE) break
  }
  return sortBodyMeasurements(rows)
}

/** Loads all body measurements, using cached data when offline or unreachable. */
export async function loadBodyMeasurements(): Promise<BodyMeasurement[]> {
  const userId = await getAuthUserId()
  const cached = await getCachedBodyMeasurements(userId)
  if (isBrowserOffline() && cached !== null) return cached
  try {
    const fresh = await fetchAllMeasurements()
    const pending = (cached ?? []).filter(item => item.pending)
    const pendingIds = new Set(pending.map(item => item.id))
    const merged = sortBodyMeasurements([
      ...fresh.filter(item => !pendingIds.has(item.id)),
      ...pending,
    ])
    await setCachedValue(userId, CACHE_KEY, merged)
    return merged
  } catch (error) {
    if (cached !== null && isConnectivityError(error)) return cached
    throw error
  }
}

async function patchBodyCache(
  userId: string,
  update: (current: BodyMeasurement[]) => BodyMeasurement[],
): Promise<void> {
  const current = (await getCachedBodyMeasurements(userId)) ?? []
  await setCachedValue(userId, CACHE_KEY, update(current))
}

function normalizeInput(input: BodyMeasurementInput): BodyMeasurementInput {
  return {
    id: input.id,
    measured_on: input.measured_on,
    metric: input.metric,
    value: input.value,
    secondary_value: input.secondary_value ?? null,
    unit: input.unit,
    side: input.side ?? null,
    note: normalizeBodyNote(input.note),
  }
}

function toPayload(input: BodyMeasurementInput): BodyMeasurementSavePayload {
  return {
    id: input.id,
    measured_on: input.measured_on,
    metric: input.metric,
    value: input.value,
    secondary_value: input.secondary_value,
    unit: input.unit,
    side: input.side,
    note: input.note,
  }
}

function localMeasurement(input: BodyMeasurementInput): BodyMeasurement {
  return {
    ...input,
    created_at: new Date().toISOString(),
    pending: true,
  }
}

async function queueSave(userId: string, input: BodyMeasurementInput): Promise<BodyMeasurement> {
  const local = localMeasurement(input)
  await patchBodyCache(userId, current =>
    sortBodyMeasurements([...current.filter(item => item.id !== local.id), local]))
  await queueOfflineMutation(userId, MUTATION_TYPES.bodyMeasurementSave, toPayload(input))
  return local
}

/** Creates or updates a measurement; offline writes are kept locally and queued. */
export async function saveBodyMeasurement(input: BodyMeasurementInput): Promise<BodyMeasurement> {
  const userId = await getAuthUserId()
  const validation = validateBodyMeasurementInput(input)
  if (validation) throw appError('validation', validation)
  if (!UUID_PATTERN.test(input.id)) throw appError('validation', 'Invalid measurement id.')
  const normalized = normalizeInput(input)

  if (isBrowserOffline()) return queueSave(userId, normalized)

  try {
    const data = await runDb<BodyMeasurementRow>(
      async () => {
        const { data: row, error } = await supabase
          .from('body_measurements')
          .upsert({
            id: normalized.id,
            user_id: userId,
            measured_on: normalized.measured_on,
            metric: normalized.metric,
            value: normalized.value,
            secondary_value: normalized.secondary_value,
            unit: normalized.unit,
            side: normalized.side,
            note: normalized.note,
            client_mutation_id: normalized.id,
          }, { onConflict: 'id' })
          .select(COLUMNS)
          .single()
        return { data: row as BodyMeasurementRow | null, error }
      },
      { fallback: 'Could not save your measurement. Please try again.', idempotent: true },
    )
    if (!data) throw appError('data', 'Could not save your measurement. Please try again.')
    const saved = rowToBodyMeasurement(data)
    await patchBodyCache(userId, current =>
      sortBodyMeasurements([...current.filter(item => item.id !== saved.id), saved]))
    return saved
  } catch (error) {
    if (!isConnectivityError(error)) throw error
    return queueSave(userId, normalized)
  }
}

async function queueDelete(userId: string, id: string): Promise<void> {
  await patchBodyCache(userId, current => current.filter(item => item.id !== id))
  const payload: BodyMeasurementDeletePayload = { id }
  await queueOfflineMutation(userId, MUTATION_TYPES.bodyMeasurementDelete, payload)
}

/** Deletes a measurement; offline deletes are queued after any pending save. */
export async function deleteBodyMeasurement(id: string): Promise<void> {
  const userId = await getAuthUserId()
  const cached = (await getCachedBodyMeasurements(userId)) ?? []
  const pending = cached.some(item => item.id === id && item.pending)

  if (isBrowserOffline()) {
    await queueDelete(userId, id)
    return
  }

  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('body_measurements')
          .delete()
          .eq('id', id)
          .eq('user_id', userId)
        return { data: null, error }
      },
      { fallback: 'Could not delete that measurement. Please try again.' },
    )
    await patchBodyCache(userId, current => current.filter(item => item.id !== id))
    // A queued save could otherwise recreate a row deleted before it synced.
    if (pending) {
      const payload: BodyMeasurementDeletePayload = { id }
      await queueOfflineMutation(userId, MUTATION_TYPES.bodyMeasurementDelete, payload)
    }
  } catch (error) {
    if (!isConnectivityError(error)) throw error
    await queueDelete(userId, id)
  }
}

/** Small helper exported for tests / callers that need to seed or clear cache. */
export async function saveCachedBodyMeasurements(userId: string, items: BodyMeasurement[]): Promise<void> {
  await setCachedValue(userId, CACHE_KEY, sortBodyMeasurements(items))
}

export type { BodyMetric, BodyMetricUnit, BodySide }
export { isBodyMetric, isValidIsoDate }
