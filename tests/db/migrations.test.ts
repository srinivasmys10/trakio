import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, migrationFiles, queryAsSuperuser, signInAs } from './harness'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data)
     values ($1, 'a@example.com', '{"username":"Alice_1"}'),
            ($2, 'b@example.com', '{}')`,
    [USER_A, USER_B],
  )
})

afterAll(async () => {
  await db?.close()
})

describe('migrations', () => {
  it('apply cleanly in filename order on a fresh database', () => {
    expect(migrationFiles()).toEqual([
      '20261220000000_baseline_schema_and_rls.sql',
      '20261222000000_add_workout_slot_completed_at.sql',
      '20261222000001_add_performance_indexes.sql',
      '20261223000000_typed_columns_and_completion_sync.sql',
      '20261223000001_exercise_archive_progress_tables.sql',
      '20261223000002_contract_drop_completed_boolean.sql',
    ])
  })

  it('use typed columns for ownership, dates and weekdays', async () => {
    const rows = await queryAsSuperuser<{ table_name: string; column_name: string; data_type: string; udt_name: string }>(
      db,
      `select table_name, column_name, data_type, udt_name
         from information_schema.columns
        where table_schema = 'public'
          and ((table_name in ('workout_plans', 'workout_day_completions') and column_name in ('user_id', 'week_start', 'weekday'))
            or (table_name = 'exercise_library' and column_name = 'created_by')
            or (table_name in ('marathon_completions', 'exercise_favourites') and column_name = 'user_id'))`,
    )
    const lookup = Object.fromEntries(rows.map(r => [`${r.table_name}.${r.column_name}`, r.data_type === 'USER-DEFINED' ? r.udt_name : r.data_type]))
    expect(lookup).toMatchObject({
      'workout_plans.user_id': 'uuid',
      'workout_plans.week_start': 'date',
      'workout_plans.weekday': 'weekday',
      'workout_day_completions.user_id': 'uuid',
      'workout_day_completions.week_start': 'date',
      'workout_day_completions.weekday': 'weekday',
      'exercise_library.created_by': 'uuid',
      'marathon_completions.user_id': 'uuid',
      'exercise_favourites.user_id': 'uuid',
    })
  })

  it('drop the legacy completed boolean after the contract migration', async () => {
    const rows = await queryAsSuperuser<{ table_name: string; column_name: string }>(
      db,
      `select table_name, column_name
         from information_schema.columns
        where table_schema = 'public'
          and table_name in ('workout_plans', 'workout_day_completions')
          and column_name = 'completed'`,
    )
    expect(rows).toEqual([])
  })

  it('drop legacy tables', async () => {
    const rows = await queryAsSuperuser<{ table_name: string }>(
      db,
      `select table_name from information_schema.tables
        where table_schema = 'public'
          and table_name in ('meal_library','meal_library_ingredients','meal_plans','training_progress','gym_exercises','gym_splits')`,
    )
    expect(rows).toEqual([])
  })

  it('create a profile server-side on signup with a normalised username', async () => {
    const rows = await queryAsSuperuser<{ id: string; username: string | null }>(
      db,
      'select id, username from public.user_profiles order by id',
    )
    expect(rows).toEqual([
      { id: USER_A, username: 'alice_1' },
      { id: USER_B, username: null },
    ])
  })

  it('reject invalid weekdays and dates', async () => {
    await signInAs(db, USER_A)
    const exerciseId = await insertExercise('Push-up')
    await expectRejected(
      db.query(
        `insert into public.workout_plans (week_start, weekday, exercise_id) values ('2026-12-21', 'Funday', $1)`,
        [exerciseId],
      ),
    )
    await expectRejected(
      db.query(
        `insert into public.workout_plans (week_start, weekday, exercise_id) values ('2026-02-30', 'Monday', $1)`,
        [exerciseId],
      ),
    )
  })

  it('upgrades an existing deployment that still has legacy text check constraints', async () => {
    const legacyDb = await createTestDb({
      afterMigration: async (file, testDb) => {
        if (file !== '20261222000001_add_performance_indexes.sql') return
        await testDb.exec(`
          alter table public.workout_plans
            add constraint workout_plans_weekday_check
            check (weekday in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'));
          alter table public.workout_plans
            add constraint workout_plans_week_start_check
            check (week_start ~ '^\\d{4}-\\d{2}-\\d{2}$');
          alter table public.workout_day_completions
            add constraint workout_day_completions_weekday_check
            check (weekday in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'));
        `)
      },
    })
    try {
      const legacyConstraints = await queryAsSuperuser<{ conname: string }>(
        legacyDb,
        `select conname from pg_constraint
          where conname in (
            'workout_plans_weekday_check',
            'workout_plans_week_start_check',
            'workout_day_completions_weekday_check'
          )`,
      )
      expect(legacyConstraints).toEqual([])

      const types = await queryAsSuperuser<{ table_name: string; column_name: string; udt_name: string }>(
        legacyDb,
        `select table_name, column_name, udt_name
           from information_schema.columns
          where table_schema = 'public'
            and ((table_name = 'workout_plans' and column_name in ('week_start', 'weekday'))
              or (table_name = 'workout_day_completions' and column_name in ('week_start', 'weekday')))`,
      )
      const lookup = Object.fromEntries(types.map(r => [`${r.table_name}.${r.column_name}`, r.udt_name]))
      expect(lookup).toMatchObject({
        'workout_plans.week_start': 'date',
        'workout_plans.weekday': 'weekday',
        'workout_day_completions.week_start': 'date',
        'workout_day_completions.weekday': 'weekday',
      })
    } finally {
      await legacyDb.close()
    }
  })
})

describe('completed_at-only completion', () => {
  it('stores completion solely as a nullable timestamp on slots', async () => {
    await signInAs(db, USER_A)
    const exerciseId = await insertExercise('Squat')

    const inserted = await db.query<{ id: number; completed_at: string | null }>(
      `insert into public.workout_plans (week_start, weekday, exercise_id, completed_at, sort_order)
       values ('2026-12-21', 'Monday', $1, now(), 99)
       returning id, completed_at`,
      [exerciseId],
    )
    expect(inserted.rows[0]?.completed_at).not.toBeNull()
    const slotId = inserted.rows[0]!.id

    const cleared = await db.query<{ completed_at: string | null }>(
      `update public.workout_plans set completed_at = null where id = $1
       returning completed_at`,
      [slotId],
    )
    expect(cleared.rows[0]?.completed_at).toBeNull()

    await expectRejected(
      db.query(`update public.workout_plans set completed = true where id = $1`, [slotId]),
    )
  })

  it('stores day completion solely as a nullable timestamp', async () => {
    await signInAs(db, USER_A)
    const row = await db.query<{ completed_at: string | null }>(
      `insert into public.workout_day_completions (week_start, weekday, completed_at)
       values ('2026-12-28', 'Tuesday', now())
       returning completed_at`,
    )
    expect(row.rows[0]?.completed_at).not.toBeNull()
    const updated = await db.query<{ completed_at: string | null }>(
      `update public.workout_day_completions set completed_at = null
        where week_start = '2026-12-28' and weekday = 'Tuesday'
       returning completed_at`,
    )
    expect(updated.rows[0]?.completed_at).toBeNull()
    await expectRejected(
      db.query(
        `update public.workout_day_completions set completed = false
          where week_start = '2026-12-28' and weekday = 'Tuesday'`,
      ),
    )
  })
})

async function insertExercise(name: string): Promise<number> {
  const row = await db.query<{ id: number }>(
    `insert into public.exercise_library (name) values ($1) returning id::bigint as id`,
    [name],
  )
  return Number(row.rows[0]!.id)
}

describe('row level security', () => {
  let userAExercise: number
  let userBExercise: number

  beforeAll(async () => {
    await signInAs(db, USER_A)
    userAExercise = await insertExercise('Alice plank')
    await signInAs(db, USER_B)
    userBExercise = await insertExercise('Bob lunge')
  })

  it('lets any authenticated user read the shared library', async () => {
    await signInAs(db, USER_B)
    const seen = await db.query<{ id: number }>('select id::bigint as id from public.exercise_library where id = $1', [userAExercise])
    expect(seen.rows).toHaveLength(1)
  })

  it('restricts library writes to the creator', async () => {
    await signInAs(db, USER_B)
    const updated = await db.query(
      'update public.exercise_library set name = $1 where id = $2 returning id',
      ['hijacked', userAExercise],
    )
    expect(updated.rows).toHaveLength(0)

    const deleted = await db.query(
      'delete from public.exercise_library where id = $1 returning id',
      [userAExercise],
    )
    expect(deleted.rows).toHaveLength(0)

    await expectRejected(
      db.query(
        `insert into public.exercise_library (name, created_by) values ('spoof', $1)`,
        [USER_A],
      ),
    )
  })

  it('isolates workout plans and day completions per user', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.workout_plans (week_start, weekday, exercise_id, completed_at, sort_order)
       values ('2026-12-21', 'Wednesday', $1, now(), 1)`,
      [userAExercise],
    )
    await db.query(
      `insert into public.workout_day_completions (week_start, weekday, completed_at)
       values ('2026-12-21', 'Wednesday', now())`,
    )

    await signInAs(db, USER_B)
    const plans = await db.query('select id from public.workout_plans')
    expect(plans.rows).toHaveLength(0)
    const days = await db.query('select id from public.workout_day_completions')
    expect(days.rows).toHaveLength(0)

    const updated = await db.query(
      `update public.workout_plans set notes = 'hacked' returning id`,
    )
    expect(updated.rows).toHaveLength(0)

    await expectRejected(
      db.query(
        `insert into public.workout_plans (user_id, week_start, weekday, exercise_id)
         values ($1, '2026-12-21', 'Monday', $2)`,
        [USER_A, userBExercise],
      ),
    )
  })

  it('scopes last-performed to the caller and only completed slots', async () => {
    await signInAs(db, USER_A)
    const incompleteExercise = await insertExercise('Never completed')
    await db.query(
      `insert into public.workout_plans (week_start, weekday, exercise_id, completed_at, sort_order)
       values ('2026-12-21', 'Thursday', $1, null, 2)`,
      [incompleteExercise],
    )
    const rowsA = await db.query<{ exercise_id: number; last_performed: string | null }>(
      'select exercise_id::bigint as exercise_id, last_performed from public.get_exercise_last_performed()',
    )
    expect(rowsA.rows.map(r => Number(r.exercise_id))).toContain(userAExercise)
    expect(rowsA.rows.map(r => Number(r.exercise_id))).not.toContain(userBExercise)
    expect(rowsA.rows.map(r => Number(r.exercise_id))).not.toContain(incompleteExercise)

    await signInAs(db, USER_B)
    const rowsB = await db.query<{ exercise_id: number }>(
      'select exercise_id::bigint as exercise_id from public.get_exercise_last_performed()',
    )
    expect(rowsB.rows).toHaveLength(0)
  })

  it('isolates marathon completions and favourites per user', async () => {
    await signInAs(db, USER_A)
    await db.query(`insert into public.marathon_completions (plan_id, date) values ('sub-3-30', '2026-12-22')`)
    await db.query(`insert into public.exercise_favourites (exercise_id) values ($1)`, [userBExercise])

    await signInAs(db, USER_B)
    expect((await db.query('select 1 from public.marathon_completions')).rows).toHaveLength(0)
    expect((await db.query('select 1 from public.exercise_favourites')).rows).toHaveLength(0)
    const deleted = await db.query('delete from public.marathon_completions returning date')
    expect(deleted.rows).toHaveLength(0)
    await expectRejected(
      db.query(`insert into public.exercise_favourites (user_id, exercise_id) values ($1, $2)`, [USER_A, userAExercise]),
    )

    await signInAs(db, USER_A)
    expect((await db.query('select 1 from public.marathon_completions')).rows).toHaveLength(1)
    expect((await db.query('select 1 from public.exercise_favourites')).rows).toHaveLength(1)
  })

  it('restricts storage writes to the user folder', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into storage.objects (bucket_id, name) values ('exercise-audio', $1)`,
      [`${USER_A}/note.webm`],
    )
    await expectRejected(
      db.query(
        `insert into storage.objects (bucket_id, name) values ('exercise-audio', $1)`,
        [`${USER_B}/note.webm`],
      ),
    )
    const readable = await db.query('select id from storage.objects')
    expect(readable.rows).toHaveLength(1)
  })
})

describe('exercise archive protection', () => {
  it('archives instead of deleting when another user has the exercise planned', async () => {
    await signInAs(db, USER_A)
    const exerciseId = await insertExercise('Shared cardio')

    await signInAs(db, USER_B)
    await db.query(
      `insert into public.workout_plans (week_start, weekday, exercise_id, sort_order)
       values ('2026-12-21', 'Friday', $1, 1)`,
      [exerciseId],
    )

    // Creator A still issues a hard delete (current client behaviour).
    await signInAs(db, USER_A)
    const deleted = await db.query(
      'delete from public.exercise_library where id = $1 returning id',
      [exerciseId],
    )
    expect(deleted.rows).toHaveLength(0)

    const rows = await queryAsSuperuser<{ archived_at: string | null }>(
      db,
      'select archived_at from public.exercise_library where id = $1',
      [exerciseId],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.archived_at).not.toBeNull()

    // B's plan slot survives.
    await signInAs(db, USER_B)
    const slots = await db.query('select id from public.workout_plans where exercise_id = $1', [exerciseId])
    expect(slots.rows).toHaveLength(1)
  })

  it('still hard-deletes an unreferenced exercise owned by the caller', async () => {
    await signInAs(db, USER_A)
    const exerciseId = await insertExercise('Unused stretch')
    const deleted = await db.query(
      'delete from public.exercise_library where id = $1 returning id',
      [exerciseId],
    )
    expect(deleted.rows).toHaveLength(1)
  })
})
