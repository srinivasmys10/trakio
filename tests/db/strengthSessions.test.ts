import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Strength sessions (migration 20261231000008_strength_sessions.sql) ──────

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

const ID = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SESSION_1 = ID(1)
const SESSION_2 = ID(2)
const SESSION_3 = ID(3)
const EX_1 = ID(10)
const EX_2 = ID(11)
const EX_3 = ID(12)
const SET_1 = ID(20)
const SET_2 = ID(21)
const SET_3 = ID(22)

let db: PGlite
let benchId: number
let squatId: number

function makeSet(id: string, position: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    position,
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
    ...overrides,
  }
}

function makePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_1,
    client_mutation_id: 'mutation-1',
    name: 'Push day',
    notes: 'Felt strong',
    started_at: '2026-12-31T07:00:00.000Z',
    ended_at: '2026-12-31T07:45:00.000Z',
    duration_s: 2700,
    timezone: 'Australia/Sydney',
    local_date: '2026-12-31',
    is_deload: false,
    source: 'manual',
    source_uid: null,
    client_updated_at: '2026-12-31T07:46:00.000Z',
    exercises: [
      {
        id: EX_1,
        exercise_id: benchId,
        exercise_name: 'Bench Press snapshot',
        position: 0,
        notes: 'Paused',
        rest_s: 120,
        sets: [
          makeSet(SET_1, 0, { reps: 10, weight_kg: 40, set_kind: 'warmup' }),
          makeSet(SET_2, 1, { reps: 8, weight_kg: 60, rpe: 8.5, note: 'Easy' }),
        ],
      },
      {
        id: EX_2,
        exercise_id: squatId,
        exercise_name: 'Back Squat',
        position: 1,
        notes: null,
        rest_s: 150,
        sets: [
          makeSet(SET_3, 0, { reps: 5, weight_kg: 100, set_kind: 'failure' }),
        ],
      },
    ],
    ...overrides,
  }
}

async function save(payload: Record<string, unknown>) {
  const result = await db.query<{ r: { status: string; id?: string; updated_at?: string } }>(
    'select public.save_strength_session($1::jsonb) as r',
    [JSON.stringify(payload)],
  )
  return result.rows[0]!.r
}

async function deleteSession(id: string) {
  const result = await db.query<{ r: { status: string } }>(
    'select public.delete_strength_session($1::uuid) as r',
    [id],
  )
  return result.rows[0]!.r
}

async function count(table: string, where = 'true'): Promise<number> {
  const rows = await queryAsSuperuser<{ n: number }>(
    db, `select count(*)::int as n from public.${table} where ${where}`,
  )
  return rows[0]!.n
}

async function insertExercise(name: string): Promise<number> {
  const row = await db.query<{ id: number }>(
    `insert into public.exercise_library (name) values ($1) returning id::bigint as id`,
    [name],
  )
  return Number(row.rows[0]!.id)
}

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')`,
    [USER_A, USER_B],
  )
  await signInAs(db, USER_A)
  benchId = await insertExercise('Strength Bench Press')
  squatId = await insertExercise('Strength Back Squat')
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await queryAsSuperuser(db, 'delete from public.strength_session_tombstones')
  await queryAsSuperuser(db, 'delete from public.strength_sessions')
})

describe('strength schema and RPC contract', () => {
  it('round-trips a session with nested exercises and sets through the RPC', async () => {
    await signInAs(db, USER_A)
    const result = await save(makePayload())
    expect(result.status).toBe('saved')
    expect(result.id).toBe(SESSION_1)
    expect(typeof result.updated_at).toBe('string')

    const sessions = await db.query<Record<string, unknown>>('select * from public.strength_sessions')
    expect(sessions.rows).toHaveLength(1)
    expect(sessions.rows[0]).toMatchObject({
      id: SESSION_1,
      user_id: USER_A,
      client_mutation_id: 'mutation-1',
      name: 'Push day',
      notes: 'Felt strong',
      duration_s: 2700,
      timezone: 'Australia/Sydney',
      is_deload: false,
      source: 'manual',
    })
    const localDate = await db.query<{ d: string }>('select local_date::text as d from public.strength_sessions')
    expect(localDate.rows).toEqual([{ d: '2026-12-31' }])

    const exercises = await db.query<Record<string, unknown>>(
      'select * from public.strength_session_exercises order by position',
    )
    expect(exercises.rows.map(row => row.exercise_name)).toEqual(['Bench Press snapshot', 'Back Squat'])
    expect(exercises.rows.map(row => Number(row.exercise_id))).toEqual([benchId, squatId])
    expect(exercises.rows.map(row => row.rest_s)).toEqual([120, 150])

    const sets = await db.query<Record<string, unknown>>(
      'select * from public.strength_sets order by session_exercise_id, position',
    )
    expect(sets.rows).toHaveLength(3)
    const working = sets.rows.find(row => row.id === SET_2)!
    expect(working).toMatchObject({ set_kind: 'working', reps: 8, note: 'Easy' })
    expect(Number(working.weight_kg)).toBe(60)
    expect(Number(working.rpe)).toBe(8.5)
    const warmup = sets.rows.find(row => row.id === SET_1)!
    expect(warmup).toMatchObject({ set_kind: 'warmup', reps: 10 })
    const failure = sets.rows.find(row => row.id === SET_3)!
    expect(failure).toMatchObject({ set_kind: 'failure', reps: 5 })
    expect(Number(failure.weight_kg)).toBe(100)

    // Other users cannot see any of these rows.
    await signInAs(db, USER_B)
    expect((await db.query('select * from public.strength_sessions')).rows).toEqual([])
    expect((await db.query('select * from public.strength_session_exercises')).rows).toEqual([])
    expect((await db.query('select * from public.strength_sets')).rows).toEqual([])
    expect((await db.query('select * from public.strength_session_tombstones')).rows).toEqual([])
  })

  it('supports timed and distance sets, bodyweight sets, null optionals and blank-name default', async () => {
    await signInAs(db, USER_A)
    const payload = makePayload({
      name: '   ',
      notes: null,
      is_deload: true,
      exercises: [
        {
          id: EX_1,
          exercise_id: benchId,
          exercise_name: 'Carry',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [
            makeSet(SET_1, 0, { reps: null, weight_kg: null, duration_s: 45, rpe: null, rir: 2 }),
            makeSet(SET_2, 1, { reps: 12, weight_kg: null, distance_m: 100.5 }),
          ],
        },
      ],
    })
    expect((await save(payload)).status).toBe('saved')
    const session = (await db.query<{ name: string; is_deload: boolean; notes: string | null }>(
      'select name, is_deload, notes from public.strength_sessions',
    )).rows[0]!
    expect(session).toEqual({ name: 'Workout', is_deload: true, notes: null })
    const sets = await db.query<Record<string, unknown>>('select * from public.strength_sets order by position')
    expect(sets.rows[0]).toMatchObject({ reps: null, duration_s: 45, rir: 2, set_kind: 'working' })
    expect(sets.rows[0].weight_kg).toBeNull()
    expect(sets.rows[1]).toMatchObject({ reps: 12 })
    expect(Number(sets.rows[1].distance_m)).toBe(100.5)
  })

  it('replays idempotently, rejects duplicate mutation ids on other sessions and accepts later edits', async () => {
    await signInAs(db, USER_A)
    const payload = makePayload()
    expect((await save(payload)).status).toBe('saved')
    expect((await save(payload)).status).toBe('saved')
    expect(await count('strength_sessions')).toBe(1)
    expect(await count('strength_session_exercises')).toBe(2)
    expect(await count('strength_sets')).toBe(3)

    // Same mutation id for a different session id is rejected.
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({ id: SESSION_2 }))],
    ))
    expect(await count('strength_sessions')).toBe(1)

    // A later edit uses the same session id and a new mutation id.
    const edited = makePayload({
      client_mutation_id: 'mutation-2',
      name: 'Push day edited',
      notes: null,
      client_updated_at: '2026-12-31T08:00:00.000Z',
      exercises: [
        {
          id: EX_3,
          exercise_id: benchId,
          exercise_name: 'Bench Press snapshot',
          position: 0,
          notes: null,
          rest_s: 90,
          sets: [makeSet(SET_1, 0, { reps: 9, weight_kg: 62.5, rpe: 9 })],
        },
      ],
    })
    expect((await save(edited)).status).toBe('saved')
    expect(await count('strength_sessions')).toBe(1)
    expect(await count('strength_session_exercises')).toBe(1)
    expect(await count('strength_sets')).toBe(1)
    const stored = await db.query<Record<string, unknown>>('select name, notes, client_mutation_id from public.strength_sessions')
    expect(stored.rows[0]).toMatchObject({ name: 'Push day edited', notes: null, client_mutation_id: 'mutation-2' })
    const set = (await db.query<Record<string, unknown>>('select * from public.strength_sets')).rows[0]!
    expect(set).toMatchObject({ id: SET_1, reps: 9 })
    expect(Number(set.weight_kg)).toBe(62.5)

    // Equal client_updated_at is last-write-wins (applied, not stale).
    const equalStamp = makePayload({
      ...edited,
      client_mutation_id: 'mutation-3',
      name: 'Same timestamp wins',
    })
    expect((await save(equalStamp)).status).toBe('saved')
    expect((await db.query<{ name: string }>('select name from public.strength_sessions')).rows[0]!.name)
      .toBe('Same timestamp wins')
  })

  it('rejects stale writes without modifying rows and returns deleted for tombstoned sessions', async () => {
    await signInAs(db, USER_A)
    const payload = makePayload({ client_updated_at: '2026-12-31T10:00:00.000Z' })
    expect((await save(payload)).status).toBe('saved')

    const stale = await save(makePayload({
      client_mutation_id: 'older-mutation',
      name: 'Stale edit',
      client_updated_at: '2026-12-31T09:00:00.000Z',
      exercises: [],
    }))
    expect(stale).toEqual({ status: 'stale' })
    expect(await count('strength_sessions')).toBe(1)
    expect(await count('strength_session_exercises')).toBe(2)
    expect(await count('strength_sets')).toBe(3)
    expect((await db.query<{ name: string }>('select name from public.strength_sessions')).rows[0]!.name)
      .toBe('Push day')

    // Delete is idempotent and records an owner-only tombstone.
    expect(await deleteSession(SESSION_1)).toEqual({ status: 'deleted' })
    expect(await count('strength_sessions')).toBe(0)
    expect(await count('strength_session_exercises')).toBe(0)
    expect(await count('strength_sets')).toBe(0)
    expect((await db.query('select session_id from public.strength_session_tombstones')).rows)
      .toEqual([{ session_id: SESSION_1 }])
    expect(await deleteSession(SESSION_1)).toEqual({ status: 'deleted' })
    expect(await count('strength_session_tombstones')).toBe(1)

    // A delayed save with a newer timestamp cannot resurrect the session.
    expect(await save(makePayload({
      client_mutation_id: 'resurrection',
      client_updated_at: '2026-12-31T12:00:00.000Z',
    }))).toEqual({ status: 'deleted' })
    expect(await count('strength_sessions')).toBe(0)
    expect(await count('strength_sets')).toBe(0)

    // Deleting an unknown session is idempotent too.
    expect(await deleteSession(SESSION_2)).toEqual({ status: 'deleted' })
    expect((await db.query('select session_id from public.strength_session_tombstones order by session_id')).rows)
      .toEqual([{ session_id: SESSION_1 }, { session_id: SESSION_2 }])
  })

  it('isolates cross-user ownership and prevents attaching children to another user session', async () => {
    await signInAs(db, USER_A)
    expect((await save(makePayload())).status).toBe('saved')

    await signInAs(db, USER_B)
    // Same session id: cannot overwrite or learn about A's row.
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({
        client_mutation_id: 'b-mutation',
        client_updated_at: '2026-12-31T12:00:00.000Z',
      }))],
    ))
    // B's delete only affects B's tombstone and leaves A's session intact.
    expect(await deleteSession(SESSION_1)).toEqual({ status: 'deleted' })
    const bTombstones = await db.query('select session_id from public.strength_session_tombstones')
    expect(bTombstones.rows).toEqual([{ session_id: SESSION_1 }])

    // B cannot bind a child exercise or set to A's session via composite FKs.
    await expectRejected(db.query(
      `insert into public.strength_session_exercises
         (id, user_id, session_id, exercise_id, exercise_name, position)
       values ($1, $2, $3, $4, 'Sneaky', 0)`,
      [EX_1, USER_B, SESSION_1, benchId],
    ))
    await expectRejected(db.query(
      `insert into public.strength_sets (id, user_id, session_exercise_id, position, reps)
       values ($1, $2, $3, 0, 5)`,
      [SET_1, USER_B, EX_1],
    ))

    await signInAs(db, USER_A)
    expect((await db.query('select session_id from public.strength_session_tombstones')).rows).toEqual([])
    expect(await count('strength_sessions')).toBe(1)
    expect(await count('strength_session_exercises')).toBe(2)
  })

  it('revokes direct writes and exposes the expected indexes, RLS and grants', async () => {
    await signInAs(db, USER_A)
    expect((await save(makePayload())).status).toBe('saved')

    await expectRejected(db.query(
      `insert into public.strength_sessions
         (id, client_mutation_id, name, started_at, ended_at, duration_s, timezone, local_date, client_updated_at)
       values ($1, 'x', 'Direct', now(), now(), 0, 'UTC', '2026-12-31', now())`,
      [SESSION_2],
    ))
    await expectRejected(db.query(`update public.strength_sessions set name = 'Hacked' where id = $1`, [SESSION_1]))
    await expectRejected(db.query(`delete from public.strength_sessions where id = $1`, [SESSION_1]))
    await expectRejected(db.query(
      `insert into public.strength_session_exercises
         (id, session_id, exercise_id, exercise_name, position)
       values ($1, $2, $3, 'Direct', 0)`,
      [EX_3, SESSION_1, benchId],
    ))
    await expectRejected(db.query(`update public.strength_sets set reps = 99 where id = $1`, [SET_1]))
    await expectRejected(db.query(`delete from public.strength_sets where id = $1`, [SET_1]))
    await expectRejected(db.query(
      `insert into public.strength_session_tombstones (session_id) values ($1)`,
      [SESSION_2],
    ))
    await expectRejected(db.query(`select * from public.strength_sessions where id = $1 for update`, [SESSION_1]))

    // Anonymous and signed-out callers cannot execute the RPCs.
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role anon')
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(makePayload())]))
    await expectRejected(db.query('select public.delete_strength_session($1::uuid)', [SESSION_1]))
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role authenticated')
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(makePayload())]))
    await expectRejected(db.query('select public.delete_strength_session($1::uuid)', [SESSION_1]))

    // RLS enabled on all four tables with SELECT-only owner policies.
    const tables = ['strength_sessions', 'strength_session_exercises', 'strength_sets', 'strength_session_tombstones']
    for (const table of tables) {
      const info = await queryAsSuperuser<{ relrowsecurity: boolean }>(
        db,
        `select relrowsecurity from pg_class where oid = $1::regclass`,
        [`public.${table}`],
      )
      expect(info[0]!.relrowsecurity).toBe(true)
      const policies = await queryAsSuperuser<{ cmd: string; qual: string }>(
        db,
        `select cmd, qual from pg_policies where schemaname = 'public' and tablename = $1`,
        [table],
      )
      expect(policies).toHaveLength(1)
      expect(policies[0]!.cmd).toBe('SELECT')
      expect(policies[0]!.qual).toContain('auth.uid()')
    }

    const indexes = await queryAsSuperuser<{ indexname: string }>(
      db,
      `select indexname from pg_indexes
        where schemaname = 'public'
          and tablename in ('strength_sessions', 'strength_session_exercises', 'strength_sets', 'strength_session_tombstones')`,
    )
    const names = indexes.map(row => row.indexname)
    expect(names).toContain('strength_sessions_source_uid_key')
    expect(names).toContain('strength_sessions_user_started_idx')
    expect(names).toContain('strength_sessions_user_local_date_idx')
    expect(names).toContain('strength_session_exercises_session_idx')
    expect(names).toContain('strength_session_exercises_user_exercise_idx')
    expect(names).toContain('strength_sets_exercise_idx')
    expect(names).toContain('strength_sets_user_idx')
  })

  it('archives referenced exercises instead of deleting and keeps history snapshots readable', async () => {
    await signInAs(db, USER_A)
    const exerciseId = await insertExercise('Temporary Session Exercise')
    expect((await save(makePayload({
      exercises: [
        {
          id: EX_1,
          exercise_id: exerciseId,
          exercise_name: 'Original Snapshot Name',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [makeSet(SET_1, 0)],
        },
      ],
    }))).status).toBe('saved')

    // Deleting the exercise archives it because the session references it.
    const deleted = await db.query('delete from public.exercise_library where id = $1 returning id', [exerciseId])
    expect(deleted.rows).toHaveLength(0)
    const archived = await queryAsSuperuser<{ archived_at: string | null }>(
      db, 'select archived_at from public.exercise_library where id = $1', [exerciseId],
    )
    expect(archived[0]?.archived_at).not.toBeNull()

    // History is still readable with its snapshot name.
    const exercises = await db.query<{ exercise_id: number; exercise_name: string }>(
      'select exercise_id::bigint as exercise_id, exercise_name from public.strength_session_exercises',
    )
    expect(exercises.rows.map(row => ({ exercise_id: Number(row.exercise_id), name: row.exercise_name })))
      .toEqual([{ exercise_id: exerciseId, name: 'Original Snapshot Name' }])

    // New sessions cannot use archived exercises.
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({
        id: SESSION_2,
        client_mutation_id: 'archived-new',
        exercises: [{
          id: EX_2,
          exercise_id: exerciseId,
          exercise_name: 'Original Snapshot Name',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [makeSet(SET_2, 0)],
        }],
      }))],
    ))

    // Editing the existing session while preserving the archived reference works.
    expect((await save(makePayload({
      client_mutation_id: 'archived-edit',
      client_updated_at: '2026-12-31T08:00:00.000Z',
      exercises: [{
        id: EX_1,
        exercise_id: exerciseId,
        exercise_name: 'Original Snapshot Name',
        position: 0,
        notes: 'Edited',
        rest_s: null,
        sets: [makeSet(SET_1, 0, { reps: 9 })],
      }],
    }))).status).toBe('saved')
    expect((await db.query<{ reps: number }>('select reps from public.strength_sets')).rows)
      .toEqual([{ reps: 9 }])

    // Another session cannot newly attach an archived exercise.
    expect((await save(makePayload({ id: SESSION_2, client_mutation_id: 'm2', exercises: [] }))).status).toBe('saved')
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({
        id: SESSION_2,
        client_mutation_id: 'm3',
        client_updated_at: '2026-12-31T09:00:00.000Z',
        exercises: [{
          id: EX_2,
          exercise_id: exerciseId,
          exercise_name: 'Original Snapshot Name',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [makeSet(SET_2, 0)],
        }],
      }))],
    ))
  })

  it('rolls back atomically when a child insert fails', async () => {
    await signInAs(db, USER_A)
    expect((await save(makePayload())).status).toBe('saved')
    // Second session owns SET_3 already; A's first session is saved with its own ids.
    const other = makePayload({
      id: SESSION_2,
      client_mutation_id: 'other',
      exercises: [
        {
          id: EX_3,
          exercise_id: benchId,
          exercise_name: 'Other',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [makeSet(SET_3, 0)],
        },
      ],
    })
    // First session currently uses SET_3 too, so remove it from session 1 first.
    expect((await save(makePayload({
      client_mutation_id: 'trim',
      client_updated_at: '2026-12-31T07:50:00.000Z',
      exercises: [makePayload().exercises[0]],
    }))).status).toBe('saved')
    expect((await save(other)).status).toBe('saved')

    // Updating session 1 with session 2's set UUID fails on the primary key and
    // leaves the previous session 1 session and children untouched.
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({
        client_mutation_id: 'collision',
        name: 'Should not persist',
        client_updated_at: '2026-12-31T09:00:00.000Z',
        exercises: [{
          id: EX_1,
          exercise_id: benchId,
          exercise_name: 'Bench Press snapshot',
          position: 0,
          notes: null,
          rest_s: null,
          sets: [makeSet(SET_3, 0)],
        }],
      }))],
    ))
    const session = await queryAsSuperuser<{ name: string; client_mutation_id: string }>(
      db, 'select name, client_mutation_id from public.strength_sessions where id = $1', [SESSION_1],
    )
    expect(session).toEqual([{ name: 'Push day', client_mutation_id: 'trim' }])
    const exercises = await queryAsSuperuser<{ session_id: string; id: string }>(
      db, 'select session_id, id from public.strength_session_exercises order by session_id',
    )
    expect(exercises).toHaveLength(2)
    expect(exercises.find(row => row.session_id === SESSION_1)?.id).toBe(EX_1)
    const sets = await queryAsSuperuser<{ id: string; session_exercise_id: string }>(
      db, 'select id, session_exercise_id from public.strength_sets',
    )
    expect(sets.map(row => row.id).sort()).toEqual([SET_1, SET_2, SET_3].sort())
    expect(sets.filter(row => row.session_exercise_id === EX_1)).toHaveLength(2)
  })

  it('enforces source_uid deduplication per user and source only', async () => {
    const remap = (payload: Record<string, unknown>, base: number) => ({
      ...payload,
      exercises: (payload.exercises as Array<Record<string, unknown>>).map((exercise, exIndex) => ({
        ...exercise,
        id: ID(base + exIndex),
        sets: (exercise.sets as Array<Record<string, unknown>>).map((set, setIndex) => ({
          ...set,
          id: ID(base + 100 + exIndex * 10 + setIndex),
        })),
      })),
    })
    await signInAs(db, USER_A)
    expect((await save(makePayload({
      source: 'import',
      source_uid: 'file:abc',
    }))).status).toBe('saved')
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(remap(makePayload({
        id: SESSION_2,
        client_mutation_id: 'import-2',
        source: 'import',
        source_uid: 'file:abc',
      }), 4000))],
    ))
    // Same source_uid with a different source is allowed.
    expect((await save(remap(makePayload({
      id: SESSION_2,
      client_mutation_id: 'template-2',
      source: 'template',
      source_uid: 'file:abc',
    }), 4100))).status).toBe('saved')
    // Another user may reuse the same source_uid.
    await signInAs(db, USER_B)
    expect((await save(remap(makePayload({
      id: SESSION_3,
      client_mutation_id: 'b-import',
      source: 'import',
      source_uid: 'file:abc',
    }), 4200))).status).toBe('saved')
    expect(await count('strength_sessions', `source = 'import'`)).toBe(2)
  })

  it('validates payload shapes, ids, limits, ranges and exercise references', async () => {
    await signInAs(db, USER_A)

    await expectRejected(db.query('select public.save_strength_session(null::jsonb)'))
    await expectRejected(db.query(`select public.save_strength_session('[]'::jsonb)`))
    await expectRejected(db.query(
      'select public.save_strength_session($1::jsonb)',
      [JSON.stringify(makePayload({ user_id: USER_B }))],
    ))

    const scalarCases: Array<Record<string, unknown>> = [
      { id: 'not-a-uuid' },
      { client_mutation_id: '' },
      { client_mutation_id: 'x'.repeat(65) },
      { name: 'x'.repeat(81) },
      { notes: 'x'.repeat(1001) },
      { timezone: '' },
      { local_date: '' },
      { local_date: '2026-02-30' },
      { started_at: '' },
      { started_at: 'not-a-time' },
      { ended_at: '2026-12-31T06:59:59.000Z' },
      { ended_at: 'not-a-time' },
      { client_updated_at: '' },
      { duration_s: -1 },
      { duration_s: 86401 },
      { duration_s: '2700' },
      { is_deload: 'false' },
      { source: 'garmin' },
      { source_uid: 'x'.repeat(201) },
      { exercises: 'not-an-array' },
      { exercises: [{ id: 'bad' }] },
      { exercises: ['not-an-object'] },
    ]
    for (const overrides of scalarCases) {
      await expectRejected(db.query(
        'select public.save_strength_session($1::jsonb)',
        [JSON.stringify(makePayload(overrides))],
      ))
    }

    const base = makePayload()
    const baseEx = base.exercises[0] as Record<string, unknown>
    const baseSet = (baseEx.sets as Array<Record<string, unknown>>)[0]!
    const exerciseCases: Array<Record<string, unknown>> = [
      { id: 'bad' },
      { exercise_id: 0 },
      { exercise_id: 99999999 },
      { exercise_id: 'not-a-number' },
      { exercise_name: '   ' },
      { exercise_name: 'x'.repeat(121) },
      { position: -1 },
      { position: 100 },
      { position: 1.5 },
      { position: 'first' },
      { notes: 'x'.repeat(1001) },
      { rest_s: -1 },
      { rest_s: 3601 },
      { rest_s: 'slow' },
      { sets: 'not-an-array' },
      { sets: [{ ...baseSet, id: 'bad' }] },
      { sets: [{ ...baseSet, position: -1 }] },
      { sets: [{ ...baseSet, position: 200 }] },
      { sets: [{ ...baseSet, set_kind: 'amrap' }] },
      { sets: [{ ...baseSet, reps: null, duration_s: null, distance_m: null }] },
      { sets: [{ ...baseSet, reps: 1001 }] },
      { sets: [{ ...baseSet, reps: '8' }] },
      { sets: [{ ...baseSet, weight_kg: -1 }] },
      { sets: [{ ...baseSet, weight_kg: 'heavy' }] },
      { sets: [{ ...baseSet, rpe: 11 }] },
      { sets: [{ ...baseSet, rir: 11 }] },
      { sets: [{ ...baseSet, note: 'x'.repeat(501) }] },
    ]
    for (const exerciseOverride of exerciseCases) {
      const payload = makePayload({ exercises: [{ ...baseEx, ...exerciseOverride }] })
      await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(payload)]))
    }

    // Duplicate ids and positions (including exercise positions across exercises).
    const duplicateExerciseIds = makePayload()
    duplicateExerciseIds.exercises[1] = { ...duplicateExerciseIds.exercises[1], id: EX_1 }
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(duplicateExerciseIds)]))

    const duplicateExercisePositions = makePayload()
    duplicateExercisePositions.exercises[1] = { ...duplicateExercisePositions.exercises[1], position: 0 }
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(duplicateExercisePositions)]))

    const duplicateSetIds = makePayload()
    duplicateSetIds.exercises[1] = {
      ...duplicateSetIds.exercises[1],
      sets: [{ ...baseSet, id: SET_1, position: 0 }],
    }
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(duplicateSetIds)]))

    const duplicateSetPositions = makePayload()
    duplicateSetPositions.exercises[0] = {
      ...duplicateSetPositions.exercises[0],
      sets: [{ ...baseSet, id: SET_1, position: 0 }, { ...baseSet, id: SET_2, position: 0 }],
    }
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(duplicateSetPositions)]))

    // Limits: 51 sets in one exercise, 101 exercises and 1001 total sets.
    const tooManySets = makePayload()
    tooManySets.exercises = [{
      ...baseEx,
      sets: Array.from({ length: 51 }, (_, i) => ({ ...baseSet, id: ID(1000 + i), position: i })),
    }]
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(tooManySets)]))

    const tooManyExercises = makePayload()
    tooManyExercises.exercises = Array.from({ length: 101 }, (_, i) => ({
      ...baseEx,
      id: ID(2000 + i),
      position: i % 100,
      sets: [],
    }))
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(tooManyExercises)]))

    const tooManyTotalSets = makePayload()
    tooManyTotalSets.exercises = Array.from({ length: 21 }, (_, exIndex) => ({
      ...baseEx,
      id: ID(3000 + exIndex),
      position: exIndex,
      sets: Array.from({ length: 50 }, (_, setIndex) => ({
        ...baseSet,
        id: ID(5000 + exIndex * 50 + setIndex),
        position: setIndex,
      })),
    }))
    await expectRejected(db.query('select public.save_strength_session($1::jsonb)', [JSON.stringify(tooManyTotalSets)]))

    // None of the invalid attempts left rows behind.
    expect(await count('strength_sessions')).toBe(0)
    expect(await count('strength_session_exercises')).toBe(0)
    expect(await count('strength_sets')).toBe(0)
    expect(await count('strength_session_tombstones')).toBe(0)

    // A valid payload still saves after all the rejected ones.
    expect((await save(makePayload())).status).toBe('saved')
  })
})
