import { supabase } from '../supabase'
import { runDb } from '../db'
import { appError } from '../errors'
import { MAX_MODE_STATE_BYTES, rememberModeRevision } from '../modeState'
import type { Json } from '../../types/json'
import type { BodyMeasurement, Weekday } from '../../types'
import type { WorkoutPlanRowWithExercise } from '../../types/rows'
import { OFFLINE_MUTATION_SCHEMA_VERSION, type OfflineMutation } from './queue'
import type { ModeId } from '../modeIds'

interface ModeStateRpcResult {
  status?: string
  revision?: number | null
  payload?: Json | null
}
import {
  MUTATION_TYPES,
  type DayClearPayload,
  type DayCompletePayload,
  type EnrollmentStartPayload,
  type FavouriteSetPayload,
  type FreeRunAddPayload,
  type FreeRunDeletePayload,
  type FreeRunUpdatePayload,
  type HiddenSetPayload,
  type MarathonSetPayload,
  type ModeStateDeletePayload,
  type ModeStateSavePayload,
  type RunActivityDeletePayload,
  type RunActivitySavePayload,
  type RunActivityUpdatePayload,
  type RunLogDeletePayload,
  type RunLogSavePayload,
  type SlotAddManyPayload,
  type SlotCompletePayload,
  type SlotRemovePayload,
  type SlotUpdatePayload,
  type BodyMeasurementSavePayload,
  type BodyMeasurementDeletePayload,
  type StrengthSessionSavePayload,
  type StrengthSessionDeletePayload,
  type GymPlaceSavePayload,
  type GymPlaceDeletePayload,
} from './mutationTypes'
import { resolveTempId, setTempId } from './tempIds'
import {
  clearLocalRunDeleted, deleteLocalRunActivity, getLocalRunActivity, getLocalRunStream, markLocalRunSynced,
} from './runActivityStore'
import { toActivityRow, toSplitRows, toStreamRow } from '../running/activityRecord'
import { removeCachedFreeRunByRef } from '../running'
import { patchCachedValue } from './readCache'


// ─── Replay queued mutations against Supabase ─────────────────────────────────
// Every operation is idempotent: natural unique keys are upserted, temp IDs are
// resolved through the persisted mapping, and client-created rows carry a
// stable client_mutation_id.

const SLOT_SELECT = `
  id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
  notes, sort_order, completed_at, created_at, client_mutation_id,
  exercise_library ( id, name, description, exercise_type, impact_areas,
                     default_sets, default_reps, sort_order, created_by,
                     archived_at, created_at )
`

const FREE_RUN_COLUMNS = 'id, ref, run_date, distance_m, duration_s, notes'
const ENROLLMENT_COLUMNS = 'id, plan_id, start_date, progress_key'

function isPlainObject(value: unknown): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

async function updateSlotsCompleted(userId: string, payload: SlotCompletePayload): Promise<void> {
  const ids: number[] = []
  for (const rawId of payload.ids) {
    ids.push(await resolveTempId(userId, 'slot', rawId))
  }
  if (ids.length === 0) return
  const stamp = payload.completed ? payload.completedAt : null
  await runDb<Array<{ id: number }>>(
    async () => {
      const { data, error } = await supabase
        .from('workout_plans')
        .update({ completed_at: stamp })
        .in('id', ids)
        .eq('user_id', userId)
        .select('id')
      return { data: (data as Array<{ id: number }> | null) ?? [], error }
    },
    { fallback: 'Could not update exercise completion. Please try again.' },
  )
}

async function applySlotAddMany(userId: string, mutationId: string, payload: SlotAddManyPayload): Promise<void> {
  if (payload.entries.length === 0) return
  const rows: Array<{
    user_id: string
    week_start: string
    weekday: Weekday
    exercise_id: number
    custom_sets: number | null
    custom_reps: string | null
    notes: string
    sort_order: number
    completed_at: string | null
    client_mutation_id: string
  }> = []
  for (let index = 0; index < payload.entries.length; index++) {
    const entry = payload.entries[index]
    const exerciseId = await resolveTempId(userId, 'exercise', entry.exerciseId)
    rows.push({
      user_id: userId,
      week_start: entry.weekStart,
      weekday: entry.weekday,
      exercise_id: exerciseId,
      custom_sets: entry.customSets ?? null,
      custom_reps: entry.customReps ?? null,
      notes: entry.notes ?? '',
      sort_order: entry.sortOrder,
      completed_at: entry.completedAt ?? null,
      client_mutation_id: `${mutationId}:${index}`,
    })
  }

  const inserted = await runDb<WorkoutPlanRowWithExercise[]>(
    async () => {
      const { data, error } = await supabase
        .from('workout_plans')
        .upsert(rows, { onConflict: 'user_id,client_mutation_id' })
        .select(SLOT_SELECT)
      return { data: (data as unknown as WorkoutPlanRowWithExercise[] | null) ?? [], error }
    },
    { fallback: 'Could not sync your planned exercises. Please try again.' },
  )

  const byClientId = new Map<string, WorkoutPlanRowWithExercise>()
  for (const row of inserted ?? []) {
    if (row.client_mutation_id) byClientId.set(row.client_mutation_id, row)
  }
  for (let index = 0; index < payload.entries.length; index++) {
    const entry = payload.entries[index]
    const row = byClientId.get(`${mutationId}:${index}`) ?? inserted?.[index]
    if (row) await setTempId(userId, 'slot', entry.localId, row.id)
  }
}

interface RunActivityRpcResult {
  status?: string
  free_run_id?: number | null
}

/** The server says the run was deleted (on any device): drop the local copy too. */
async function forgetDeletedRun(userId: string, activityId: string): Promise<void> {
  await deleteLocalRunActivity(userId, activityId)
  await removeCachedFreeRunByRef(userId, activityId)
}

async function applyRunActivitySave(userId: string, payload: RunActivitySavePayload): Promise<void> {
  const local = await getLocalRunActivity(userId, payload.activityId)
  // Deleted (or the account was cleared) before it synced: nothing to upload.
  if (!local) return
  const stream = await getLocalRunStream(userId, payload.activityId)
  const result = await runDb<RunActivityRpcResult | null>(
    async () => {
      const { data, error } = await supabase.rpc('save_run_activity', {
        p_activity: toActivityRow(local.activity),
        p_splits: toSplitRows(local.activity.splits),
        p_stream: stream ? toStreamRow(stream) : null,
        p_restore: payload.restore,
      })
      return { data: (data as RunActivityRpcResult | null) ?? null, error }
    },
    { fallback: 'Could not sync that run. Please try again.' },
  )
  // A null/malformed RPC result must fail the mutation instead of marking the
  // run synced without mapping its temporary run-list id.
  if (!result) throw appError('server', 'Could not sync that run. Please try again.')
  // 'duplicate': the same file was imported on another device first; that copy syncs down instead.
  if (result.status === 'deleted' || result.status === 'duplicate') {
    await forgetDeletedRun(userId, payload.activityId)
    return
  }
  if (typeof result.free_run_id !== 'number') {
    throw appError('server', 'Could not sync that run. Please try again.')
  }
  await setTempId(userId, 'run', payload.freeRunLocalId, result.free_run_id)
  await markLocalRunSynced(userId, payload.activityId)
}

async function patchCachedMeasurements(
  userId: string,
  update: (current: BodyMeasurement[]) => BodyMeasurement[],
): Promise<void> {
  await patchCachedValue<BodyMeasurement[]>(userId, 'body:measurements', current =>
    current === null ? null : update(current))
}

export async function replayMutation(userId: string, mutation: OfflineMutation): Promise<void> {
  if (mutation.schemaVersion !== undefined && mutation.schemaVersion !== OFFLINE_MUTATION_SCHEMA_VERSION) {
    throw appError('validation', `Unsupported saved offline change version: ${mutation.schemaVersion}`)
  }
  const { validateMutationPayload } = await import('./mutationValidation')
  const validation = validateMutationPayload(mutation.type, mutation.payload)
  if (validation === 'unknown-type') throw appError('validation', `Unknown offline change: ${mutation.type}`)
  if (validation) throw appError('validation', `Invalid saved offline change (${mutation.type}): ${validation}`)
  const payload = mutation.payload as Record<string, unknown>
  switch (mutation.type) {
    case MUTATION_TYPES.slotAdd:
      return applySlotAddMany(userId, mutation.id, payload as unknown as SlotAddManyPayload)

    case MUTATION_TYPES.slotComplete:
      return updateSlotsCompleted(userId, payload as unknown as SlotCompletePayload)

    case MUTATION_TYPES.slotUpdate: {
      const data = payload as unknown as SlotUpdatePayload
      const id = await resolveTempId(userId, 'slot', data.id)
      const patch: Record<string, unknown> = {}
      if ('custom_sets' in data.fields) patch.custom_sets = data.fields.custom_sets ?? null
      if ('custom_reps' in data.fields) patch.custom_reps = data.fields.custom_reps ?? null
      if ('notes' in data.fields) patch.notes = data.fields.notes ?? ''
      await runDb<Array<{ id: number }>>(
        async () => {
          const { data: rows, error } = await supabase
            .from('workout_plans')
            .update(patch)
            .eq('id', id)
            .eq('user_id', userId)
            .select('id')
          return { data: (rows as Array<{ id: number }> | null) ?? [], error }
        },
        { fallback: 'Could not sync the exercise update. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.slotRemove: {
      const data = payload as unknown as SlotRemovePayload
      const id = await resolveTempId(userId, 'slot', data.id)
      await runDb<Array<{ id: number }>>(
        async () => {
          const { data: rows, error } = await supabase
            .from('workout_plans')
            .delete()
            .eq('id', id)
            .eq('user_id', userId)
            .select('id')
          return { data: (rows as Array<{ id: number }> | null) ?? [], error }
        },
        { fallback: 'Could not sync the exercise removal. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.dayComplete: {
      const data = payload as unknown as DayCompletePayload
      if (data.completed) {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('workout_day_completions')
              .upsert(
                {
                  user_id: userId,
                  week_start: data.weekStart,
                  weekday: data.weekday,
                  completed_at: new Date().toISOString(),
                },
                { onConflict: 'user_id,week_start,weekday' },
              )
            return { data: null, error }
          },
          { fallback: 'Could not sync day completion. Please try again.' },
        )
      } else {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('workout_day_completions')
              .delete()
              .eq('user_id', userId)
              .eq('week_start', data.weekStart)
              .eq('weekday', data.weekday)
            return { data: null, error }
          },
          { fallback: 'Could not sync day completion. Please try again.' },
        )
      }
      return
    }

    case MUTATION_TYPES.dayClear: {
      const data = payload as unknown as DayClearPayload
      await Promise.all([
        runDb<null>(
          async () => {
            const { error } = await supabase
              .from('workout_plans')
              .delete()
              .eq('user_id', userId)
              .eq('week_start', data.weekStart)
              .eq('weekday', data.weekday)
            return { data: null, error }
          },
          { fallback: 'Could not sync the cleared day. Please try again.' },
        ),
        runDb<null>(
          async () => {
            const { error } = await supabase
              .from('workout_day_completions')
              .delete()
              .eq('user_id', userId)
              .eq('week_start', data.weekStart)
              .eq('weekday', data.weekday)
            return { data: null, error }
          },
          { fallback: 'Could not sync the cleared day. Please try again.' },
        ),
      ])
      return
    }

    case MUTATION_TYPES.freeRunAdd: {
      const data = payload as unknown as FreeRunAddPayload
      const row = await runDb<{ id: number }>(
        async () => {
          const { data: inserted, error } = await supabase
            .from('free_runs')
            .upsert(
              {
                user_id: userId,
                ref: data.ref,
                activity_type: data.activityType ?? 'run',
                run_date: data.date,
                distance_m: data.distanceM,
                duration_s: data.durationS,
                notes: data.notes,
              },
              { onConflict: 'user_id,ref' },
            )
            .select(FREE_RUN_COLUMNS)
            .single()
          return { data: (inserted as { id: number } | null) ?? null, error }
        },
        { fallback: 'Could not sync that run. Please try again.' },
      )
      if (row) await setTempId(userId, 'run', data.localId, row.id)
      return
    }

    case MUTATION_TYPES.freeRunUpdate: {
      const data = payload as unknown as FreeRunUpdatePayload
      const id = await resolveTempId(userId, 'run', data.id)
      await runDb<{ id: number }>(
        async () => {
          const { data: rows, error } = await supabase
            .from('free_runs')
            .update({
              run_date: data.input.date,
              distance_m: data.input.distanceM,
              duration_s: data.input.durationS,
              notes: data.input.notes,
              updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('user_id', userId)
            .select(FREE_RUN_COLUMNS)
            .single()
          return { data: (rows as { id: number } | null) ?? null, error }
        },
        { fallback: 'Could not sync that run update. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.freeRunDelete: {
      const data = payload as unknown as FreeRunDeletePayload
      const id = await resolveTempId(userId, 'run', data.id)
      await runDb<null>(
        async () => {
          const { error } = await supabase.from('free_runs').delete().eq('id', id).eq('user_id', userId)
          return { data: null, error }
        },
        { fallback: 'Could not sync that run removal. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.enrollmentStart: {
      const data = payload as unknown as EnrollmentStartPayload
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('running_enrollments')
            .update({ status: 'archived', archived_at: new Date().toISOString() })
            .eq('user_id', userId)
            .eq('status', 'active')
          return { data: null, error }
        },
        { fallback: 'Could not sync your running plan. Please try again.' },
      )
      const row = await runDb<{ id: number }>(
        async () => {
          const { data: inserted, error } = await supabase
            .from('running_enrollments')
            .upsert(
              {
                user_id: userId,
                plan_id: data.planId,
                start_date: data.startDate,
                progress_key: data.progressKey,
                status: 'active',
                archived_at: null,
              },
              { onConflict: 'user_id,progress_key' },
            )
            .select(ENROLLMENT_COLUMNS)
            .single()
          return { data: (inserted as { id: number } | null) ?? null, error }
        },
        { fallback: 'Could not sync your running plan. Please try again.' },
      )
      return void row
    }

    case MUTATION_TYPES.enrollmentStop:
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('running_enrollments')
            .update({ status: 'archived', archived_at: new Date().toISOString() })
            .eq('user_id', userId)
            .eq('status', 'active')
          return { data: null, error }
        },
        { fallback: 'Could not sync stopping your plan. Please try again.' },
      )
      return

    case MUTATION_TYPES.runLogSave: {
      const data = payload as unknown as RunLogSavePayload
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('marathon_run_logs')
            .upsert(
              {
                user_id: userId,
                plan_id: data.planId,
                date: data.log.date,
                distance_m: data.log.distanceM,
                duration_s: data.log.durationS,
                notes: data.log.notes,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'user_id,plan_id,date' },
            )
          return { data: null, error }
        },
        { fallback: 'Could not sync that run log. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.runLogDelete: {
      const data = payload as unknown as RunLogDeletePayload
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('marathon_run_logs')
            .delete()
            .eq('user_id', userId)
            .eq('plan_id', data.planId)
            .eq('date', data.date)
          return { data: null, error }
        },
        { fallback: 'Could not sync removing that run log. Please try again.' },
      )
      return
    }

    case MUTATION_TYPES.marathonSet: {
      const data = payload as unknown as MarathonSetPayload
      if (data.completed) {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('marathon_completions')
              .upsert(
                { user_id: userId, plan_id: data.planId, date: data.date },
                { onConflict: 'user_id,plan_id,date', ignoreDuplicates: true },
              )
            return { data: null, error }
          },
          { fallback: 'Could not sync your running progress. Please try again.' },
        )
      } else {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('marathon_completions')
              .delete()
              .eq('user_id', userId)
              .eq('plan_id', data.planId)
              .eq('date', data.date)
            return { data: null, error }
          },
          { fallback: 'Could not sync your running progress. Please try again.' },
        )
      }
      return
    }

    case MUTATION_TYPES.favouriteSet: {
      const data = payload as unknown as FavouriteSetPayload
      const exerciseId = await resolveTempId(userId, 'exercise', data.exerciseId)
      if (data.favourite) {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('exercise_favourites')
              .upsert(
                { user_id: userId, exercise_id: exerciseId },
                { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
              )
            return { data: null, error }
          },
          { fallback: 'Could not sync your favourites. Please try again.' },
        )
      } else {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('exercise_favourites')
              .delete()
              .eq('user_id', userId)
              .eq('exercise_id', exerciseId)
            return { data: null, error }
          },
          { fallback: 'Could not sync your favourites. Please try again.' },
        )
      }
      return
    }

    case MUTATION_TYPES.hiddenSet: {
      const data = payload as unknown as HiddenSetPayload
      const exerciseId = await resolveTempId(userId, 'exercise', data.exerciseId)
      if (data.hide) {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('hidden_exercises')
              .upsert(
                { user_id: userId, exercise_id: exerciseId },
                { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
              )
            return { data: null, error }
          },
          { fallback: 'Could not sync your hidden exercises. Please try again.' },
        )
      } else {
        await runDb<null>(
          async () => {
            const { error } = await supabase
              .from('hidden_exercises')
              .delete()
              .eq('user_id', userId)
              .eq('exercise_id', exerciseId)
            return { data: null, error }
          },
          { fallback: 'Could not sync your hidden exercises. Please try again.' },
        )
      }
      return
    }

    case MUTATION_TYPES.modeStateSave: {
      const data = payload as unknown as ModeStateSavePayload
      if (!isPlainObject(data.payload) || byteLength(JSON.stringify(data.payload)) > MAX_MODE_STATE_BYTES) {
        throw appError('validation', 'That mode data could not be saved because it is too large.')
      }
      const result = await runDb<ModeStateRpcResult>(
        async () => {
          const { data: rpcData, error } = await supabase.rpc('save_user_mode_state', {
            p_mode_id: data.modeId,
            p_payload: data.payload as Json,
            p_expected_revision: data.expectedRevision ?? null,
          })
          return { data: (rpcData as ModeStateRpcResult | null) ?? {}, error }
        },
        { fallback: 'Could not sync your mode data. Please try again.' },
      )
      if (result.status === 'conflict') {
        await rememberModeRevision(userId, data.modeId as ModeId, typeof result.revision === 'number' ? result.revision : null)
        throw appError('conflict', 'Your saved mode data changed on another device. Reload it and try again.')
      }
      if (typeof result.revision === 'number') await rememberModeRevision(userId, data.modeId as ModeId, result.revision)
      return
    }

    case MUTATION_TYPES.modeStateDelete: {
      const data = payload as unknown as ModeStateDeletePayload
      const result = await runDb<ModeStateRpcResult>(
        async () => {
          const { data: rpcData, error } = await supabase.rpc('delete_user_mode_state', {
            p_mode_id: data.modeId,
            p_expected_revision: data.expectedRevision ?? null,
          })
          return { data: (rpcData as ModeStateRpcResult | null) ?? {}, error }
        },
        { fallback: 'Could not sync your mode data. Please try again.' },
      )
      if (result.status === 'conflict') {
        await rememberModeRevision(userId, data.modeId as ModeId, typeof result.revision === 'number' ? result.revision : null)
        throw appError('conflict', 'Your saved mode data changed on another device. Reload it and try again.')
      }
      await rememberModeRevision(userId, data.modeId as ModeId, null)
      return
    }

    case MUTATION_TYPES.runActivitySave:
      return applyRunActivitySave(userId, payload as unknown as RunActivitySavePayload)

    case MUTATION_TYPES.runActivityUpdate: {
      const data = payload as unknown as RunActivityUpdatePayload
      const result = await runDb<RunActivityRpcResult | null>(
        async () => {
          const { data: rows, error } = await supabase.rpc('update_run_activity_details', {
            p_id: data.activityId,
            p_title: data.title,
            p_notes: data.notes,
            p_rpe: data.rpe,
            p_client_updated_at: data.clientUpdatedAt,
          })
          return { data: (rows as RunActivityRpcResult | null) ?? null, error }
        },
        { fallback: 'Could not sync that run update. Please try again.' },
      )
      if (result?.status === 'deleted') await forgetDeletedRun(userId, data.activityId)
      if (result?.status === 'stale') {
        throw appError('conflict', 'That run was changed on another device. Reload it and try again.')
      }
      return
    }

    case MUTATION_TYPES.runActivityDelete: {
      const data = payload as unknown as RunActivityDeletePayload
      await runDb<null>(
        async () => {
          const { error } = await supabase.rpc('delete_run_activity', { p_id: data.activityId })
          return { data: null, error }
        },
        { fallback: 'Could not sync removing that run. Please try again.' },
      )
      await clearLocalRunDeleted(userId, data.activityId)
      return
    }

    case MUTATION_TYPES.bodyMeasurementSave: {
      const data = payload as unknown as BodyMeasurementSavePayload
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('body_measurements')
            .upsert({
              id: data.id,
              user_id: userId,
              measured_on: data.measured_on,
              metric: data.metric,
              value: data.value,
              secondary_value: data.secondary_value,
              unit: data.unit,
              side: data.side,
              note: data.note,
              client_mutation_id: data.id,
            }, { onConflict: 'id' })
          return { data: null, error }
        },
        { fallback: 'Could not sync that measurement. Please try again.' },
      )
      await patchCachedMeasurements(userId, current =>
        current.map(item => item.id === data.id ? { ...item, pending: false } : item))
      return
    }

    case MUTATION_TYPES.bodyMeasurementDelete: {
      const data = payload as unknown as BodyMeasurementDeletePayload
      await runDb<null>(
        async () => {
          const { error } = await supabase
            .from('body_measurements')
            .delete()
            .eq('id', data.id)
            .eq('user_id', userId)
          return { data: null, error }
        },
        { fallback: 'Could not sync removing that measurement. Please try again.' },
      )
      await patchCachedMeasurements(userId, current => current.filter(item => item.id !== data.id))
      return
    }

    case MUTATION_TYPES.strengthSessionSave: {
      const { applyStrengthSessionSave } = await import('./strengthReplay')
      return applyStrengthSessionSave(userId, mutation.id, payload as unknown as StrengthSessionSavePayload)
    }

    case MUTATION_TYPES.strengthSessionDelete: {
      const { applyStrengthSessionDelete } = await import('./strengthReplay')
      return applyStrengthSessionDelete(userId, payload as unknown as StrengthSessionDeletePayload)
    }

    case MUTATION_TYPES.gymPlaceSave: {
      const data = payload as unknown as GymPlaceSavePayload
      const { saveGymPlaceFromReplay } = await import('../gymPlaces')
      await saveGymPlaceFromReplay(userId, {
        id: data.id,
        name: data.name,
        equipment: data.equipment,
        plates: data.plates,
        barKg: data.bar_kg,
        dumbbellsKg: data.dumbbells_kg,
      })
      return
    }

    case MUTATION_TYPES.gymPlaceDelete: {
      const data = payload as unknown as GymPlaceDeletePayload
      const { removeGymPlaceFromReplay } = await import('../gymPlaces')
      await removeGymPlaceFromReplay(userId, data.id)
      return
    }

    default:
      throw appError('validation', `Unknown offline change: ${mutation.type}`)
  }
}
