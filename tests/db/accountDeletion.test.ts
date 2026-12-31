import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

let db: PGlite
let tempUser = ''

beforeAll(async () => {
  db = await createTestDb()
  await db.query(`insert into auth.users (id, email) values ($1, 'delete@example.com')`, [tempUser = '44444444-4444-4444-8444-444444444444'])
})

afterAll(async () => {
  await db?.close()
})

describe('delete_my_account', () => {
  it('deletes only the caller and cascades all user data', async () => {
    const keeper = '55555555-5555-4555-8555-555555555555'
    await queryAsSuperuser(db, `insert into auth.users (id, email) values ($1, 'keep@example.com')`, [keeper])

    await signInAs(db, tempUser)
    await db.query(`insert into public.workout_day_completions (week_start, weekday, completed_at) values ('2026-12-21', 'Monday', now())`)
    await db.query(`insert into public.free_runs (run_date, distance_m, duration_s) values ('2026-12-21', 5000, 1500)`)
    await db.query(`insert into public.feature_requests (body) values ('Delete with the account')`)
    await db.query(`select public.save_user_mode_state('gauge', '{}'::jsonb, null)`)
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, secondary_value, unit)
       values ('2026-12-31', 'bodyweight', 72.5, null, 'kg'),
              ('2026-12-31', 'blood_pressure', 120, 80, 'mmHg')`,
    )
    const exercise = await db.query<{ id: number }>(
      `insert into public.exercise_library (name) values ('Delete me strength') returning id::bigint as id`,
    )
    const exerciseId = Number(exercise.rows[0]!.id)
    await db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'double', '{"increment_kg":2.5}'::jsonb)`,
      [exerciseId],
    )
    const strengthPayload = (sessionId: string, mutationId: string, exerciseRowId: string, setRowId: string) =>
      JSON.stringify({
        id: sessionId,
        client_mutation_id: mutationId,
        name: 'Delete account session',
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
          id: exerciseRowId,
          exercise_id: exerciseId,
          exercise_name: 'Delete me strength',
          position: 0,
          notes: null,
          rest_s: 90,
          sets: [{
            id: setRowId,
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
      })
    const keptSession = '99999999-0000-4000-8000-000000000001'
    const deletedSession = '99999999-0000-4000-8000-000000000002'
    await db.query('select public.save_strength_session($1::jsonb)', [
      strengthPayload(keptSession, 'delete-kept', '99999999-0000-4000-8000-000000000011', '99999999-0000-4000-8000-000000000021'),
    ])
    await db.query('select public.save_strength_session($1::jsonb)', [
      strengthPayload(deletedSession, 'delete-tombstone', '99999999-0000-4000-8000-000000000012', '99999999-0000-4000-8000-000000000022'),
    ])
    await db.query('select public.delete_strength_session($1::uuid)', [deletedSession])
    await db.query(
      `insert into public.gym_places (name, equipment, plates, bar_kg, dumbbells_kg)
       values ('Account place', array['barbell'], '[20, 10]'::jsonb, 20, array[12.5]::numeric[])`,
    )

    await signInAs(db, keeper)
    await db.query(`insert into public.feature_requests (body) values ('Keep this request')`)

    await signInAs(db, tempUser)
    await db.query('select public.delete_my_account()')

    const gone = await queryAsSuperuser(db, 'select id from auth.users where id = $1', [tempUser])
    expect(gone).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.workout_day_completions where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.free_runs where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.user_mode_state where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.body_measurements where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.strength_sessions where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.strength_session_exercises where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.strength_sets where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.strength_session_tombstones where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.strength_progression_rules where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.gym_places where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select body from public.feature_requests')).toEqual([{ body: 'Keep this request' }])
    expect((await queryAsSuperuser(db, 'select id from auth.users where id = $1', [keeper])).length).toBe(1)
    await queryAsSuperuser(db, 'delete from auth.users where id = $1', [keeper])
  })

  it('refuses signed-out callers', async () => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role authenticated')
    await expectRejected(db.query('select public.delete_my_account()'))
  })
})
