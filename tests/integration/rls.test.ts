import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * RLS + schema integration tests against a real Supabase instance (local stack
 * by default). Run with `npm run test:integration`, which starts from
 * `supabase status -o env` and skips cleanly when no stack is available.
 *
 * Two real users are created through the Auth admin API; every assertion is
 * made through the anon client signed in as that user, so PostgREST + RLS are
 * exercised exactly as the app exercises them.
 */

const URL = process.env.SUPABASE_TEST_URL ?? 'http://127.0.0.1:54321'
const ANON_KEY = process.env.SUPABASE_TEST_ANON_KEY
const SERVICE_KEY = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY

const itLive = ANON_KEY && SERVICE_KEY ? it : it.skip

let admin: SupabaseClient
let userA: SupabaseClient
let userB: SupabaseClient
let userAId: string
let userBId: string
const createdExerciseIds: number[] = []

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function signedInClient(email: string, password: string, username?: string): Promise<{ client: SupabaseClient; id: string }> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: username ? { username } : {},
  })
  if (error || !data.user) throw error ?? new Error('Could not create test user')
  const client = createClient(URL, ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error: signInError } = await client.auth.signInWithPassword({ email, password })
  if (signInError) throw signInError
  return { client, id: data.user.id }
}

beforeAll(async () => {
  if (!ANON_KEY || !SERVICE_KEY) return
  admin = createClient(URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const a = await signedInClient(`trakio-a-${run}@example.test`, `pw-a-${run}`, `trakio_${run.replace(/-/g, '_')}`.slice(0, 30).toLowerCase())
  const b = await signedInClient(`trakio-b-${run}@example.test`, `pw-b-${run}`)
  userA = a.client
  userB = b.client
  userAId = a.id
  userBId = b.id
})

afterAll(async () => {
  if (!ANON_KEY || !SERVICE_KEY) return
  // Storage objects and auth users cascade-delete most rows; remove the
  // exercises created by the tests so nothing lingers.
  if (createdExerciseIds.length > 0) {
    await admin.from('exercise_library').delete().in('id', createdExerciseIds)
  }
  if (userAId) await admin.auth.admin.deleteUser(userAId)
  if (userBId) await admin.auth.admin.deleteUser(userBId)
})

describe('schema + RLS against a live Supabase instance', () => {
  let exerciseA: number
  let exerciseB: number
  let sharedExercise: number

  itLive('applies the typed schema migrations', async () => {
    const { error } = await userA
      .from('marathon_completions')
      .upsert({ plan_id: 'sub-3-30', date: '2026-12-22' }, { onConflict: 'user_id,plan_id,date' })
    expect(error).toBeNull()

    // Legacy tables are dropped by the expand migration.
    const legacy = await admin.from('meal_plans').select('id').limit(1)
    expect(legacy.error).not.toBeNull()

    // Typed columns reject invalid values at the API boundary.
    const badWeekday = await userA
      .from('workout_plans')
      .insert({ week_start: '2026-12-21', weekday: 'Funday', exercise_id: 1 })
    expect(badWeekday.error).not.toBeNull()
  })

  itLive('creates a profile server-side on signup', async () => {
    const { data, error } = await userA.from('user_profiles').select('id, username').single()
    expect(error).toBeNull()
    expect(data?.id).toBe(userAId)
    expect(data?.username).toBe(`trakio_${run.replace(/-/g, '_')}`.slice(0, 30).toLowerCase())
  })

  itLive('serves the shared library but restricts writes to the creator', async () => {
    const insertA = await userA.from('exercise_library').insert({ name: `library-a-${run}` }).select('id').single()
    expect(insertA.error).toBeNull()
    exerciseA = insertA.data!.id
    createdExerciseIds.push(exerciseA)

    const insertB = await userB.from('exercise_library').insert({ name: `library-b-${run}`, created_by: userAId })
    expect(insertB.error).not.toBeNull()

    const visibleToB = await userB.from('exercise_library').select('id').eq('id', exerciseA)
    expect(visibleToB.error).toBeNull()
    expect(visibleToB.data?.map(r => r.id)).toContain(exerciseA)

    const updateByB = await userB.from('exercise_library').update({ name: 'hijacked' }).eq('id', exerciseA).select('id')
    expect(updateByB.data ?? []).toHaveLength(0)

    const deleteByB = await userB.from('exercise_library').delete().eq('id', exerciseA).select('id')
    expect(deleteByB.data ?? []).toHaveLength(0)

    const insertBCount = await userB.from('exercise_library').insert({ name: `library-b-${run}` }).select('id').single()
    expect(insertBCount.error).toBeNull()
    exerciseB = insertBCount.data!.id
    createdExerciseIds.push(exerciseB)
    expect(exerciseB).toBeDefined()
  })

  itLive('isolates workout plans and day completions per user', async () => {
    const { error: insertError } = await userA
      .from('workout_plans')
      .insert({ week_start: '2026-12-21', weekday: 'Monday', exercise_id: exerciseA, completed_at: new Date().toISOString(), sort_order: 1 })
    expect(insertError).toBeNull()

    const { data: bPlans } = await userB.from('workout_plans').select('id')
    expect(bPlans ?? []).toHaveLength(0)

    const { data: spoof } = await userB
      .from('workout_plans')
      .insert({ user_id: userAId, week_start: '2026-12-21', weekday: 'Monday', exercise_id: exerciseB })
    expect(spoof).toBeNull()

    const { data: updatedByB } = await userB.from('workout_plans').update({ notes: 'hacked' }).select('id')
    expect(updatedByB ?? []).toHaveLength(0)

    const { data: lastPerformedA } = await userA.rpc('get_exercise_last_performed')
    expect((lastPerformedA ?? []).map((r: { exercise_id: number }) => Number(r.exercise_id))).toContain(exerciseA)

    const { data: lastPerformedB } = await userB.rpc('get_exercise_last_performed')
    expect(lastPerformedB ?? []).toHaveLength(0)
  })

  itLive('stores completion as completed_at only and rejects legacy completed writes', async () => {
    const inserted = await userB
      .from('workout_plans')
      .insert({ week_start: '2026-12-21', weekday: 'Tuesday', exercise_id: exerciseB, completed_at: new Date().toISOString() })
      .select('id, completed_at')
      .single()
    expect(inserted.error).toBeNull()
    expect(inserted.data?.completed_at).not.toBeNull()

    const cleared = await userB
      .from('workout_plans')
      .update({ completed_at: null })
      .eq('id', inserted.data!.id)
      .select('completed_at')
      .single()
    expect(cleared.error).toBeNull()
    expect(cleared.data?.completed_at).toBeNull()

    // The contract migration dropped the boolean column.
    const legacyWrite = await userB
      .from('workout_plans')
      .update({ completed: true } as never)
      .eq('id', inserted.data!.id)
    expect(legacyWrite.error).not.toBeNull()

    const day = await userB
      .from('workout_day_completions')
      .upsert(
        { week_start: '2026-12-21', weekday: 'Tuesday', completed_at: new Date().toISOString() },
        { onConflict: 'user_id,week_start,weekday' },
      )
      .select('completed_at')
      .single()
    expect(day.error).toBeNull()
    expect(day.data?.completed_at).not.toBeNull()

    // Clearing a day removes the row (the client deletes instead of writing null).
    const clearedDay = await userB
      .from('workout_day_completions')
      .delete()
      .eq('week_start', '2026-12-21')
      .eq('weekday', 'Tuesday')
      .select('id')
    expect(clearedDay.error).toBeNull()
    expect(clearedDay.data).toHaveLength(1)
  })

  itLive('archives an exercise instead of deleting when another user has it planned', async () => {
    const created = await userA.from('exercise_library').insert({ name: `shared-${run}` }).select('id').single()
    expect(created.error).toBeNull()
    sharedExercise = created.data!.id
    createdExerciseIds.push(sharedExercise)

    const planned = await userB
      .from('workout_plans')
      .insert({ week_start: '2026-12-21', weekday: 'Wednesday', exercise_id: sharedExercise })
      .select('id')
      .single()
    expect(planned.error).toBeNull()

    // Explicit archive by the creator, and the same update by another user is blocked by RLS.
    const archivedByB = await userB
      .from('exercise_library')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', sharedExercise)
      .select('id')
    expect(archivedByB.data ?? []).toHaveLength(0)

    const archivedByA = await userA
      .from('exercise_library')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', sharedExercise)
      .select('id')
    expect(archivedByA.error).toBeNull()
    expect(archivedByA.data).toHaveLength(1)

    // A hard delete by the creator is still intercepted by the archive trigger.
    const deleted = await userA.from('exercise_library').delete().eq('id', sharedExercise).select('id')
    expect(deleted.data ?? []).toHaveLength(0)

    const { data: archived } = await userA.from('exercise_library').select('id, archived_at').eq('id', sharedExercise).single()
    expect(archived?.id).toBe(sharedExercise)
    expect(archived?.archived_at).not.toBeNull()

    const { data: slot } = await userB.from('workout_plans').select('id').eq('exercise_id', sharedExercise)
    expect(slot ?? []).toHaveLength(1)
  })

  itLive('keeps starter exercises read-only and isolates body measurements per user', async () => {
    const starterInsert = await admin
      .from('exercise_library')
      .insert({
        name: `starter-${run}`, slug: `starter-${run}`, created_by: null, is_starter: true,
        primary_muscles: ['chest'], difficulty: 'beginner',
      })
      .select('id')
      .single()
    expect(starterInsert.error).toBeNull()
    const starterId = starterInsert.data!.id as number
    createdExerciseIds.push(starterId)

    const visibleStarter = await userA.from('exercise_library').select('id').eq('id', starterId)
    expect(visibleStarter.data?.map(row => row.id)).toContain(starterId)

    const updateStarter = await userA
      .from('exercise_library')
      .update({ name: 'hijacked-starter' })
      .eq('id', starterId)
      .select('id')
    expect(updateStarter.data ?? []).toHaveLength(0)
    const deleteStarter = await userA.from('exercise_library').delete().eq('id', starterId).select('id')
    expect(deleteStarter.data ?? []).toHaveLength(0)
    const fakeStarter = await userA
      .from('exercise_library')
      .insert({ name: `fake-starter-${run}`, is_starter: true })
      .select('id')
    expect(fakeStarter.error).not.toBeNull()

    const measurementId = '10000000-0000-4000-8000-000000000901'
    const inserted = await userA
      .from('body_measurements')
      .insert({
        id: measurementId,
        measured_on: '2026-12-31',
        metric: 'bodyweight',
        value: 72.5,
        unit: 'kg',
        note: 'Morning',
      })
      .select('id')
      .single()
    expect(inserted.error).toBeNull()

    const bVisible = await userB.from('body_measurements').select('id')
    expect(bVisible.data ?? []).toHaveLength(0)
    const bUpdate = await userB
      .from('body_measurements')
      .update({ value: 99 })
      .eq('id', measurementId)
      .select('id')
    expect(bUpdate.data ?? []).toHaveLength(0)
    const bDelete = await userB.from('body_measurements').delete().eq('id', measurementId).select('id')
    expect(bDelete.data ?? []).toHaveLength(0)
    const bSpoof = await userB
      .from('body_measurements')
      .insert({ user_id: userAId, measured_on: '2026-12-31', metric: 'waist', value: 82, unit: 'cm' })
      .select('id')
    expect(bSpoof.data ?? []).toHaveLength(0)

    const badUnit = await userA
      .from('body_measurements')
      .insert({ measured_on: '2026-12-31', metric: 'bodyweight', value: 72, unit: 'lb' })
    expect(badUnit.error).not.toBeNull()
  })

  itLive('isolates strength sessions and progression rules per user through RPCs and RLS', async () => {
    const sessionId = '10000000-0000-4000-8000-000000000911'
    const sessionPayload = {
      id: sessionId,
      client_mutation_id: `live-strength-${run}`,
      name: 'Live push day',
      notes: null,
      started_at: '2026-12-31T07:00:00.000Z',
      ended_at: '2026-12-31T07:30:00.000Z',
      duration_s: 1800,
      timezone: 'UTC',
      local_date: '2026-12-31',
      is_deload: false,
      source: 'manual',
      source_uid: null,
      client_updated_at: '2026-12-31T07:31:00.000Z',
      exercises: [{
        id: '10000000-0000-4000-8000-000000000921',
        exercise_id: exerciseA,
        exercise_name: 'Live Bench',
        position: 0,
        notes: null,
        rest_s: 90,
        sets: [{
          id: '10000000-0000-4000-8000-000000000931',
          position: 0,
          reps: 8,
          weight_kg: 60,
          set_kind: 'working',
          rpe: 8,
          rir: null,
          duration_s: null,
          distance_m: null,
          reps_left: null,
          reps_right: null,
          note: null,
        }],
      }],
    }
    const saved = await userA.rpc('save_strength_session', { p_session: sessionPayload })
    expect(saved.error).toBeNull()
    expect(saved.data).toMatchObject({ status: 'saved', id: sessionId })

    const ownSessions = await userA.from('strength_sessions').select('id')
    expect(ownSessions.data?.map(row => row.id)).toContain(sessionId)
    const bSeesSessions = await userB.from('strength_sessions').select('id')
    expect(bSeesSessions.data ?? []).toHaveLength(0)
    const bSeesSets = await userB.from('strength_sets').select('id')
    expect(bSeesSets.data ?? []).toHaveLength(0)

    // Direct writes are revoked; B cannot overwrite A's session and delete does not touch it.
    const directInsert = await userB.from('strength_sessions').insert({
      id: '10000000-0000-4000-8000-000000000912',
      client_mutation_id: 'direct',
      name: 'Direct',
      started_at: '2026-12-31T07:00:00.000Z',
      ended_at: '2026-12-31T07:00:00.000Z',
      duration_s: 0,
      timezone: 'UTC',
      local_date: '2026-12-31',
      client_updated_at: '2026-12-31T07:00:00.000Z',
    } as never)
    expect(directInsert.error).not.toBeNull()
    const directUpdate = await userA.from('strength_sessions').update({ name: 'hijacked' }).eq('id', sessionId)
    expect(directUpdate.error).not.toBeNull()

    const bOverwrite = await userB.rpc('save_strength_session', {
      p_session: { ...sessionPayload, client_mutation_id: `b-${run}`, client_updated_at: '2026-12-31T09:00:00.000Z' },
    })
    expect(bOverwrite.error).not.toBeNull()
    const bDelete = await userB.rpc('delete_strength_session', { p_session_id: sessionId })
    expect(bDelete.error).toBeNull()
    const stillThere = await userA.from('strength_sessions').select('id').eq('id', sessionId)
    expect(stillThere.data?.map(row => row.id)).toEqual([sessionId])

    // Progression rules use owner-only RLS CRUD.
    const rule = await userA.from('strength_progression_rules').insert({
      exercise_id: exerciseA,
      kind: 'double',
      config: { increment_kg: 2.5, min_reps: 8, max_reps: 12 },
    }).select('id').single()
    expect(rule.error).toBeNull()
    const bRules = await userB.from('strength_progression_rules').select('id')
    expect(bRules.data ?? []).toHaveLength(0)
    const bRuleDelete = await userB.from('strength_progression_rules').delete().eq('exercise_id', exerciseA).select('id')
    expect(bRuleDelete.data ?? []).toHaveLength(0)
    const bRuleSpoof = await userB.from('strength_progression_rules').insert({
      user_id: userAId,
      exercise_id: exerciseA,
      kind: 'linear',
      config: {},
    }).select('id')
    expect(bRuleSpoof.data ?? []).toHaveLength(0)

    // Expanded body measurements enforce canonical units and pair rules.
    const bp = await userA.from('body_measurements').insert({
      measured_on: '2026-12-31',
      metric: 'blood_pressure',
      value: 120,
      secondary_value: 80,
      unit: 'mmHg',
    }).select('id').single()
    expect(bp.error).toBeNull()
    const badBp = await userA.from('body_measurements').insert({
      measured_on: '2026-12-31',
      metric: 'blood_pressure',
      value: 120,
      unit: 'mmHg',
    })
    expect(badBp.error).not.toBeNull()
    const badSide = await userA.from('body_measurements').insert({
      measured_on: '2026-12-31',
      metric: 'upper_arm',
      value: 36,
      unit: 'cm',
      side: 'middle',
    })
    expect(badSide.error).not.toBeNull()
  })

  itLive('isolates gym places per user through RLS and enforces JSON constraints', async () => {
    const created = await userA
      .from('gym_places')
      .insert({
        name: `Live Gym ${run}`,
        equipment: ['barbell', 'dumbbell'],
        plates: [25, 20, 2.5],
        bar_kg: 20,
        dumbbells_kg: [10, 20],
      })
      .select('id')
      .single()
    expect(created.error).toBeNull()
    expect(created.data?.id).toBeTruthy()

    const bVisible = await userB.from('gym_places').select('id')
    expect(bVisible.data ?? []).toHaveLength(0)
    const bUpdate = await userB.from('gym_places').update({ name: 'Stolen' }).eq('id', created.data!.id).select('id')
    expect(bUpdate.data ?? []).toHaveLength(0)
    const bDelete = await userB.from('gym_places').delete().eq('id', created.data!.id).select('id')
    expect(bDelete.data ?? []).toHaveLength(0)
    const bSpoof = await userB
      .from('gym_places')
      .insert({ user_id: userAId, name: 'Forged' })
      .select('id')
    expect(bSpoof.error).not.toBeNull()

    const badPlates = await userA.from('gym_places').insert({ name: 'Bad', plates: [501] })
    expect(badPlates.error).not.toBeNull()
    const badEquipment = await userA.from('gym_places').insert({ name: 'Bad', equipment: ['spaceship'] })
    expect(badEquipment.error).not.toBeNull()
    const badBar = await userA.from('gym_places').insert({ name: 'Bad', bar_kg: -1 })
    expect(badBar.error).not.toBeNull()

    const updated = await userA.from('gym_places').update({ name: 'Updated' }).eq('id', created.data!.id).select('name').single()
    expect(updated.error).toBeNull()
    expect(updated.data?.name).toBe('Updated')
  })

  itLive('isolates marathon completions and favourites per user', async () => {
    const { error: favError } = await userA.from('exercise_favourites').insert({ exercise_id: exerciseB })
    expect(favError).toBeNull()

    const { data: bFavs } = await userB.from('exercise_favourites').select('exercise_id')
    expect(bFavs ?? []).toHaveLength(0)

    const { data: bMarathon } = await userB.from('marathon_completions').select('date')
    expect(bMarathon ?? []).toHaveLength(0)

    const { data: deleted } = await userB.from('marathon_completions').delete().select('date')
    expect(deleted ?? []).toHaveLength(0)
  })
})
