import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

const USER_A = 'aaaaaaaa-1111-4111-8111-111111111111'
const USER_B = 'bbbbbbbb-2222-4222-8222-222222222222'
const SESSION = 'cccccccc-3333-4333-8333-333333333333'
const EX_ROW = 'dddddddd-4444-4444-8444-444444444444'
const SET_ROW = 'eeeeeeee-5555-4555-8555-555555555555'

function sessionPayload(mutationId: string, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: SESSION,
    client_mutation_id: mutationId,
    name: 'Restore me',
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
      id: EX_ROW,
      exercise_id: 1,
      exercise_name: 'Bench Press',
      position: 0,
      notes: null,
      rest_s: 90,
      sets: [{
        id: SET_ROW,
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
    ...overrides,
  })
}

function activity(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ffffffff-6666-4666-8666-666666666666',
    title: 'Run',
    notes: null,
    rpe: 7,
    started_at: '2026-12-31T07:00:00.000Z',
    timezone: 'UTC',
    local_date: '2026-12-31',
    elapsed_s: 1800,
    moving_s: 1750,
    moving_time_estimated: false,
    distance_m: 5000,
    elevation_gain_m: null,
    elevation_loss_m: null,
    avg_heart_rate_bpm: null,
    max_heart_rate_bpm: null,
    avg_cadence_spm: null,
    calories_kcal: null,
    source: 'phone',
    source_uid: null,
    recording_platform: 'web',
    has_route: false,
    route_bounds: null,
    gps_quality: null,
    engine_version: 1,
    activity_type: 'run',
    client_updated_at: '2026-12-31T07:31:00.000Z',
    ...overrides,
  }
}

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email) values ($1, 'restore-a@example.com'), ($2, 'restore-b@example.com')`,
    [USER_A, USER_B],
  )
  await queryAsSuperuser(db, `insert into public.exercise_library (name) values ('Bench Press')`)
})

afterAll(async () => {
  await db?.close()
})

describe('replace-restore RPC contract', () => {
  it('clears all owned restorable tables atomically and preserves other users', async () => {
    await signInAs(db, USER_A)
    await db.query(`select public.save_strength_session($1::jsonb)`, [sessionPayload('restore-1')])
    await db.query(`select public.save_user_mode_state('paper', '{"notes":"old"}'::jsonb, null)`)
    await db.query(
      `insert into public.body_measurements (id, measured_on, metric, value, unit)
       values ('10000000-0000-4000-8000-000000000020', '2026-12-31', 'bodyweight', 72.5, 'kg')`,
    )
    await db.query(
      `insert into public.saved_week_splits (id, name, days)
       values ('10000000-0000-4000-8000-000000000010', 'Old split', '{"v":1}'::jsonb)`,
    )
    await db.query(
      `insert into public.workout_plans (week_start, weekday, exercise_id, notes)
       values ('2026-12-28', 'Monday', 1, '')`,
    )
    await db.query(
      `insert into public.workout_day_completions (week_start, weekday, completed_at)
       values ('2026-12-28', 'Monday', now())`,
    )
    await db.query(
      `insert into public.gym_places (name, equipment, plates, bar_kg, dumbbells_kg)
       values ('Old gym', array['barbell'], '[20]'::jsonb, 20, array[10]::numeric[])`,
    )

    await signInAs(db, USER_B)
    await db.query(`insert into public.gym_places (name, equipment, plates, bar_kg, dumbbells_kg)
      values ('B gym', array['barbell'], '[20]'::jsonb, 20, array[10]::numeric[])`)
    await db.query(`select public.save_user_mode_state('gauge', '{"b":true}'::jsonb, null)`)

    await signInAs(db, USER_A)
    const clear = await db.query<{ clear_user_restore_data: Record<string, unknown> }>(
      `select public.clear_user_restore_data()`,
    )
    expect(clear.rows[0].clear_user_restore_data).toMatchObject({
      cleared: true, strength_sessions: 1, body_measurements: 1, saved_splits: 1, gym_places: 1,
    })
    const aOwned = await queryAsSuperuser<Record<string, unknown>>(db, `
      select
        (select count(*) from public.strength_sessions where user_id = $1)::int as sessions,
        (select count(*) from public.body_measurements where user_id = $1)::int as measurements,
        (select count(*) from public.saved_week_splits where user_id = $1)::int as splits,
        (select count(*) from public.workout_plans where user_id = $1)::int as plans,
        (select count(*) from public.workout_day_completions where user_id = $1)::int as completions,
        (select count(*) from public.user_mode_state where user_id = $1)::int as modes,
        (select count(*) from public.gym_places where user_id = $1)::int as gyms,
        (select count(*) from public.strength_session_tombstones where user_id = $1)::int as tombstones
    `, [USER_A])
    expect(aOwned[0]).toEqual({
      sessions: 0, measurements: 0, splits: 0, plans: 0, completions: 0, modes: 0, gyms: 0, tombstones: 1,
    })
    const bOwned = await queryAsSuperuser<Record<string, unknown>>(db, `
      select
        (select count(*) from public.gym_places where user_id = $1)::int as gyms,
        (select count(*) from public.user_mode_state where user_id = $1)::int as modes
    `, [USER_B])
    expect(bOwned[0]).toEqual({ gyms: 1, modes: 1 })

    await signInAs(db, USER_A)
    // A plain save must still respect the tombstone created by replace cleanup.
    expect((await db.query<{ save_strength_session: { status: string } }>(
      `select public.save_strength_session($1::jsonb)`, [sessionPayload('after-clear')],
    )).rows[0].save_strength_session).toEqual({ status: 'deleted' })
    // The restore RPC clears the tombstone and persists the original row and children.
    const restored = await db.query<{ restore_strength_session: { status: string } }>(
      `select public.restore_strength_session($1::jsonb)`, [sessionPayload('restored')],
    )
    expect(restored.rows[0].restore_strength_session.status).toBe('saved')
    const restoredCounts = await queryAsSuperuser<Record<string, unknown>>(db, `
      select
        (select count(*) from public.strength_sessions where user_id = $1 and id = $2)::int as sessions,
        (select count(*) from public.strength_session_exercises where user_id = $1 and session_id = $2)::int as exercises,
        (select count(*) from public.strength_sets where user_id = $1 and session_exercise_id = $3)::int as sets,
        (select count(*) from public.strength_session_tombstones where user_id = $1 and session_id = $2)::int as tombstones
    `, [USER_A, SESSION, EX_ROW])
    expect(restoredCounts[0]).toEqual({ sessions: 1, exercises: 1, sets: 1, tombstones: 0 })
  })
})

describe('username availability and auth uniqueness', () => {
  it('reports availability case-insensitively without exposing owners', async () => {
    await queryAsSuperuser(db, `insert into auth.users (id, email, raw_user_meta_data)
      values ('12345678-1234-4234-8234-123456789012', 'alice@example.com', '{"username":"Alice"}'::jsonb)`)
    await signInAs(db, USER_A)
    const free = await db.query<{ is_username_available: boolean }>(
      `select public.is_username_available('  NewUser  ') as is_username_available`,
    )
    expect(free.rows[0].is_username_available).toBe(true)
    const taken = await db.query<{ is_username_available: boolean }>(
      `select public.is_username_available('alice') as is_username_available`,
    )
    expect(taken.rows[0].is_username_available).toBe(false)
    const empty = await db.query<{ is_username_available: boolean }>(
      `select public.is_username_available('   ') as is_username_available`,
    )
    expect(empty.rows[0].is_username_available).toBe(false)
  })
})

describe('replay RPC input hardening', () => {
  it('rejects malformed run UUIDs/timestamps with safe validation errors', async () => {
    await signInAs(db, USER_A)
    const nowIso = new Date().toISOString()
    for (const payload of [
      activity({ id: 'not-a-uuid', started_at: nowIso, client_updated_at: nowIso }),
      activity({ id: '', started_at: nowIso, client_updated_at: nowIso }),
      activity({ started_at: 'not-a-timestamp', client_updated_at: nowIso }),
      activity({ rpe: 'high', started_at: nowIso, client_updated_at: nowIso }),
    ]) {
      const error = await expectRejected(db.query(
        'select public.save_run_activity($1::jsonb, $2::jsonb, null, false)',
        [JSON.stringify(payload), '[]'],
      ))
      expect(error.message).toMatch(/Activity|invalid value/i)
    }
  })

  it('returns stable invalid-value errors for malformed strength fields', async () => {
    await signInAs(db, USER_A)
    const error = await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [sessionPayload('bad-strength', { id: 'not-uuid' })],
    ))
    expect(error.message).toContain('Session id must be a UUID')
    const error2 = await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [sessionPayload('bad-strength-2', { started_at: 'nope' })],
    ))
    expect(error2.message).toMatch(/Session|invalid value/i)
  })
})
