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
      '20261224000000_modes_run_logs_arcade_xp.sql',
      '20261224000001_running_enrollments_free_runs.sql',
      '20261224000002_user_week_split.sql',
      '20261224000003_saved_week_splits.sql',
      '20261224000004_hidden_exercises.sql',
      '20261225000000_expand_preferred_mode.sql',
      '20261225000001_user_mode_state.sql',
      '20261226000000_offline_idempotency.sql',
      '20261226000001_remove_exercise_audio.sql',
      '20261227000000_run_activities.sql',
      '20261228000000_run_activity_import_dedupe.sql',
      '20261229000000_activity_type.sql',
      '20261230000000_feature_requests.sql',
      '20261231000000_validate_legacy_constraints.sql',
      '20261231000001_exercise_library_limits.sql',
      '20261231000002_feature_requests_hardening.sql',
      '20261231000003_mode_state_versions.sql',
      '20261231000004_run_activity_timestamps.sql',
      '20261231000005_account_deletion.sql',
      '20261231000006_exercise_metadata.sql',
      '20261231000007_body_measurements.sql',
      '20261231000008_strength_sessions.sql',
      '20261231000009_strength_progression_rules.sql',
      '20261231000010_body_measurements_expanded.sql',
      '20261231000011_gym_places.sql',
      '20261231000012_rpc_hardening.sql',
      '20261231000013_restore_rpcs.sql',
      '20261231000014_username_availability.sql',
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

  it('validates the legacy expand/contract constraints', async () => {
    const rows = await queryAsSuperuser<{ conname: string; convalidated: boolean }>(
      db,
      `select conname, convalidated from pg_constraint
        where conname in (
          'exercise_library_name_not_blank',
          'exercise_library_default_sets_positive',
          'exercise_library_sort_order_nonnegative',
          'workout_plans_custom_sets_positive',
          'workout_plans_notes_length'
        )
        order by conname`,
    )
    expect(rows.map(row => row.conname)).toEqual([
      'exercise_library_default_sets_positive',
      'exercise_library_name_not_blank',
      'exercise_library_sort_order_nonnegative',
      'workout_plans_custom_sets_positive',
      'workout_plans_notes_length',
    ])
    expect(rows.every(row => row.convalidated === true)).toBe(true)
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

  it('removes the unused audio column, bucket, policies and objects', async () => {
    const upgradeDb = await createTestDb({
      afterMigration: async (file, testDb) => {
        if (file !== '20261220000000_baseline_schema_and_rls.sql') return
        await testDb.query(
          `insert into storage.objects (bucket_id, name) values ('exercise-audio', $1)`,
          [`${USER_A}/legacy-note.webm`],
        )
        await testDb.query(
          `insert into public.exercise_library (name, audio_url, created_by) values ('Legacy audio cue', 'https://example.test/cue.webm', $1)`,
          [USER_A],
        )
      },
    })
    try {
      const columns = await queryAsSuperuser<{ column_name: string }>(
        upgradeDb,
        `select column_name from information_schema.columns
          where table_schema = 'public' and table_name = 'exercise_library' and column_name = 'audio_url'`,
      )
      expect(columns).toEqual([])

      const buckets = await queryAsSuperuser<{ id: string }>(
        upgradeDb,
        `select id from storage.buckets where id = 'exercise-audio'`,
      )
      expect(buckets).toEqual([])

      const objects = await queryAsSuperuser<{ id: string }>(
        upgradeDb,
        `select id from storage.objects where bucket_id = 'exercise-audio'`,
      )
      expect(objects).toEqual([])

      const policies = await queryAsSuperuser<{ policyname: string }>(
        upgradeDb,
        `select policyname from pg_policies
          where schemaname = 'storage' and tablename = 'objects' and policyname like 'exercise_audio_%'`,
      )
      expect(policies).toEqual([])

      const exercises = await queryAsSuperuser<{ name: string }>(
        upgradeDb,
        `select name from public.exercise_library where name = 'Legacy audio cue'`,
      )
      expect(exercises).toHaveLength(1)
    } finally {
      await upgradeDb.close()
    }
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

describe('modes, run logs and Arcade XP migration', () => {
  it('stores a valid preferred mode on the own profile and rejects unknown modes', async () => {
    await signInAs(db, USER_A)
    await db.query(`update public.user_profiles set preferred_mode = 'paper' where id = $1`, [USER_A])
    const rows = await queryAsSuperuser<{ preferred_mode: string | null }>(
      db, 'select preferred_mode from public.user_profiles where id = $1', [USER_A],
    )
    expect(rows).toEqual([{ preferred_mode: 'paper' }])

    await signInAs(db, USER_A)
    await expectRejected(db.query(`update public.user_profiles set preferred_mode = 'neon' where id = $1`, [USER_A]))

    // Newly registered modes are accepted as a saved default too.
    await signInAs(db, USER_A)
    await db.query(`update public.user_profiles set preferred_mode = 'paper' where id = $1`, [USER_A])
    for (const mode of ['camp', 'gauge', 'longgame']) {
      await db.query(`update public.user_profiles set preferred_mode = $1 where id = $2`, [mode, USER_A])
    }
    const latest = await queryAsSuperuser<{ preferred_mode: string | null }>(
      db, 'select preferred_mode from public.user_profiles where id = $1', [USER_A],
    )
    expect(latest).toEqual([{ preferred_mode: 'longgame' }])
    await db.query(`update public.user_profiles set preferred_mode = 'paper' where id = $1`, [USER_A])

    // Another user's profile is invisible, so the update changes nothing.
    await signInAs(db, USER_B)
    await db.query(`update public.user_profiles set preferred_mode = 'kinetic' where id = $1`, [USER_A])
    const after = await queryAsSuperuser<{ preferred_mode: string | null }>(
      db, 'select preferred_mode from public.user_profiles where id = $1', [USER_A],
    )
    expect(after).toEqual([{ preferred_mode: 'paper' }])
  })

  it('keeps marathon run logs private, validated and one per date', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.marathon_run_logs (plan_id, date, distance_m, duration_s, notes)
       values ('sub-3-30', '2026-12-20', 12000, 3600, 'Easy')`,
    )
    await expectRejected(db.query(
      `insert into public.marathon_run_logs (plan_id, date, distance_m) values ('sub-3-30', '2026-12-21', 250000)`,
    ))
    await expectRejected(db.query(
      `insert into public.marathon_run_logs (plan_id, date, duration_s) values ('sub-3-30', '2026-12-22', -1)`,
    ))
    await expectRejected(db.query(
      `insert into public.marathon_run_logs (plan_id, date) values ('sub-3-30', '2026-12-20')`,
    ))
    await db.query(`update public.marathon_run_logs set distance_m = 13000 where date = '2026-12-20'`)

    await signInAs(db, USER_B)
    const seen = await db.query('select * from public.marathon_run_logs')
    expect(seen.rows).toEqual([])
    await db.query(`delete from public.marathon_run_logs where date = '2026-12-20'`)
    await expectRejected(db.query(
      `insert into public.marathon_run_logs (user_id, plan_id, date) values ($1, 'sub-3-30', '2026-12-23')`, [USER_A],
    ))

    const rows = await queryAsSuperuser<{ distance_m: number }>(db, 'select distance_m from public.marathon_run_logs')
    expect(rows).toEqual([{ distance_m: 13000 }])
  })

  it('makes the XP ledger append-only, once per reward and fixed per kind', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.arcade_xp_events (ref_key, kind, xp, earned_on)
       values ('s:2026-12-21:Monday:1', 'strength_slot', 25, '2026-12-21')`,
    )
    // Same reward again is ignored, never paid twice.
    await db.query(
      `insert into public.arcade_xp_events (ref_key, kind, xp, earned_on)
       values ('s:2026-12-21:Monday:1', 'strength_slot', 25, '2026-12-21')
       on conflict (user_id, ref_key) do nothing`,
    )
    // XP values are fixed per kind.
    await expectRejected(db.query(
      `insert into public.arcade_xp_events (ref_key, kind, xp, earned_on)
       values ('cheat', 'strength_slot', 9999, '2026-12-21')`,
    ))
    await expectRejected(db.query(
      `insert into public.arcade_xp_events (ref_key, kind, xp, earned_on) values ('x', 'bonus', 25, '2026-12-21')`,
    ))
    // No update or delete: earned XP cannot be edited or revoked from the client.
    await expectRejected(db.query(`update public.arcade_xp_events set xp = 50`))
    await expectRejected(db.query(`delete from public.arcade_xp_events`))

    await signInAs(db, USER_B)
    expect((await db.query('select * from public.arcade_xp_events')).rows).toEqual([])
    await expectRejected(db.query(
      `insert into public.arcade_xp_events (user_id, ref_key, kind, xp, earned_on)
       values ($1, 'steal', 'strength_slot', 25, '2026-12-21')`, [USER_A],
    ))

    const rows = await queryAsSuperuser<{ ref_key: string; xp: number }>(db, 'select ref_key, xp from public.arcade_xp_events')
    expect(rows).toEqual([{ ref_key: 's:2026-12-21:Monday:1', xp: 25 }])
  })
})

describe('generic running migration', () => {
  it('backfills an active sub-3-30 enrolment for users with marathon history', async () => {
    const history = await createTestDb({
      afterMigration: async (file, testDb) => {
        if (file !== '20261224000000_modes_run_logs_arcade_xp.sql') return
        await testDb.query(
          `insert into auth.users (id, email) values ($1, 'h@example.com')`, [USER_A],
        )
        await testDb.query(
          `insert into public.marathon_completions (user_id, plan_id, date) values ($1, 'sub-3-30', '2026-10-06')`, [USER_A],
        )
      },
    })
    const rows = await queryAsSuperuser<{ plan_id: string; start_date: string; progress_key: string; status: string }>(
      history, `select plan_id, start_date::text as start_date, progress_key, status from public.running_enrollments`,
    )
    expect(rows).toEqual([{ plan_id: 'sub-3-30', start_date: '2026-10-05', progress_key: 'sub-3-30', status: 'active' }])
    await history.close()
  })

  it('allows one active enrolment per user, Monday starts only, and keeps them private', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.running_enrollments (plan_id, start_date, progress_key) values ('5k-8', '2026-12-21', '5k-8@2026-12-21')`,
    )
    await expectRejected(db.query(
      `insert into public.running_enrollments (plan_id, start_date, progress_key) values ('10k-10', '2026-12-28', '10k-10@2026-12-28')`,
    ))
    await expectRejected(db.query(
      `insert into public.running_enrollments (plan_id, start_date, progress_key, status) values ('10k-10', '2026-12-24', 'x', 'archived')`,
    ))
    // Switching: archive the active one, then start another.
    await db.query(`update public.running_enrollments set status = 'archived', archived_at = now() where status = 'active'`)
    await db.query(
      `insert into public.running_enrollments (plan_id, start_date, progress_key) values ('10k-10', '2026-12-28', '10k-10@2026-12-28')`,
    )

    await signInAs(db, USER_B)
    expect((await db.query('select * from public.running_enrollments')).rows).toEqual([])
    await expectRejected(db.query(
      `insert into public.running_enrollments (user_id, plan_id, start_date, progress_key) values ($1, 'base-8', '2026-12-28', 'k')`, [USER_A],
    ))
  })

  it('stores free runs with a measure, privately, and keeps the ref on restore', async () => {
    await signInAs(db, USER_A)
    const created = await db.query<{ ref: string }>(
      `insert into public.free_runs (run_date, distance_m, duration_s, notes) values ('2026-12-24', 5000, 1500, 'Park loop') returning ref`,
    )
    const ref = created.rows[0].ref
    expect(ref).toMatch(/^[0-9a-f-]{36}$/)
    expect((await db.query<{ activity_type: string }>('select activity_type from public.free_runs')).rows)
      .toEqual([{ activity_type: 'run' }])
    await expectRejected(db.query(`insert into public.free_runs (run_date) values ('2026-12-24')`))
    await expectRejected(db.query(`insert into public.free_runs (run_date, distance_m) values ('2026-12-24', 999999)`))
    await expectRejected(db.query(`insert into public.free_runs (run_date, distance_m, activity_type) values ('2026-12-24', 5000, 'swim')`))
    await db.query(`delete from public.free_runs where ref = $1`, [ref])
    await db.query(`insert into public.free_runs (ref, run_date, distance_m) values ($1, '2026-12-24', 5000)`, [ref])
    await expectRejected(db.query(`insert into public.free_runs (ref, run_date, distance_m) values ($1, '2026-12-25', 1000)`, [ref]))

    await signInAs(db, USER_B)
    expect((await db.query('select * from public.free_runs')).rows).toEqual([])
    await db.query(`delete from public.free_runs`)
    const rows = await queryAsSuperuser<{ distance_m: number }>(db, 'select distance_m from public.free_runs')
    expect(rows).toEqual([{ distance_m: 5000 }])
  })
})

describe('week split migration', () => {
  const split = { v: 1, days: { Monday: { enabled: true, focuses: ['chest', 'upper_body'], count: 5 } } }

  it('saves a versioned split on the own profile only', async () => {
    await signInAs(db, USER_A)
    await db.query('update public.user_profiles set week_split = $1 where id = $2', [JSON.stringify(split), USER_A])
    const rows = await queryAsSuperuser<{ week_split: unknown }>(
      db, 'select week_split from public.user_profiles where id = $1', [USER_A],
    )
    expect(rows).toEqual([{ week_split: split }])

    await signInAs(db, USER_B)
    await db.query('update public.user_profiles set week_split = null where id = $1', [USER_A])
    const after = await queryAsSuperuser<{ week_split: unknown }>(
      db, 'select week_split from public.user_profiles where id = $1', [USER_A],
    )
    expect(after).toEqual([{ week_split: split }])
  })

  it('rejects anything that is not a small v1 split object', async () => {
    await signInAs(db, USER_A)
    const bad = [
      '[]',
      '"text"',
      JSON.stringify({ v: 2, days: {} }),
      JSON.stringify({ v: 1, days: [] }),
      JSON.stringify({ v: 1, days: { notes: 'x'.repeat(5000) } }),
    ]
    for (const value of bad) {
      await expectRejected(db.query('update public.user_profiles set week_split = $1 where id = $2', [value, USER_A]))
    }
    await db.query('update public.user_profiles set week_split = null where id = $1', [USER_A])
  })
})

describe('saved week splits migration', () => {
  const days = JSON.stringify({ Monday: { enabled: true, focuses: ['push'], count: 4 } })

  it('keeps named splits private, with unique names per user', async () => {
    await signInAs(db, USER_A)
    await db.query(`insert into public.saved_week_splits (name, days) values ('Strength block', $1)`, [days])
    await expectRejected(db.query(`insert into public.saved_week_splits (name, days) values ('  strength BLOCK ', $1)`, [days]))
    await expectRejected(db.query(`insert into public.saved_week_splits (name, days) values ('   ', $1)`, [days]))
    await expectRejected(db.query(`insert into public.saved_week_splits (name, days) values ('Bad', '[]')`))

    await signInAs(db, USER_B)
    expect((await db.query('select * from public.saved_week_splits')).rows).toEqual([])
    // Another user may use the same name.
    await db.query(`insert into public.saved_week_splits (name, days) values ('Strength block', $1)`, [days])
    await db.query(`delete from public.saved_week_splits where name = 'Strength block'`)
    const left = await queryAsSuperuser<{ user_id: string }>(db, 'select user_id from public.saved_week_splits')
    expect(left).toEqual([{ user_id: USER_A }])
  })

  it('restores a deleted split with the same id', async () => {
    await signInAs(db, USER_A)
    const { rows } = await db.query<{ id: string }>(`select id from public.saved_week_splits where name = 'Strength block'`)
    const id = rows[0].id
    await db.query('delete from public.saved_week_splits where id = $1', [id])
    await db.query(`insert into public.saved_week_splits (id, name, days) values ($1, 'Strength block', $2)`, [id, days])
    expect((await db.query('select id from public.saved_week_splits where id = $1', [id])).rows).toHaveLength(1)
  })

  it('allows at most 12 per user', async () => {
    await signInAs(db, USER_A)
    for (let i = 2; i <= 12; i++) {
      await db.query(`insert into public.saved_week_splits (name, days) values ($1, $2)`, [`Split ${i}`, days])
    }
    await expectRejected(db.query(`insert into public.saved_week_splits (name, days) values ('Split 13', $1)`, [days]))
    await db.query(`delete from public.saved_week_splits`)
  })
})

describe('mode-native state migration', () => {
  const payload = { experiments: [{ id: 'exp_1', name: 'Dawn vs Dusk' }] }

  it('upgrades an existing deployment from the five-mode default constraint', async () => {
    let legacyRejected = false
    const upgradeDb = await createTestDb({
      afterMigration: async (file, testDb) => {
        if (file !== '20261224000004_hidden_exercises.sql') return
        await testDb.query(
          `insert into auth.users (id, email) values ($1, 'upgrade@example.com')`,
          [USER_A],
        )
        // At this point only the original five-mode constraint exists.
        try {
          await testDb.query(
            `update public.user_profiles set preferred_mode = 'camp' where id = $1`,
            [USER_A],
          )
        } catch {
          legacyRejected = true
        }
      },
    })
    try {
      expect(legacyRejected).toBe(true)
      await signInAs(upgradeDb, USER_A)
      for (const mode of ['camp', 'score', 'gauge', 'fieldlab', 'relay', 'longgame']) {
        await upgradeDb.query(
          `update public.user_profiles set preferred_mode = $1 where id = $2`,
          [mode, USER_A],
        )
      }
      const rows = await queryAsSuperuser<{ preferred_mode: string }>(
        upgradeDb,
        'select preferred_mode from public.user_profiles where id = $1',
        [USER_A],
      )
      expect(rows).toEqual([{ preferred_mode: 'longgame' }])
    } finally {
      await upgradeDb.close()
    }
  })

  it('stores versioned mode state per user and per mode, privately', async () => {
    await signInAs(db, USER_A)
    const saved = async (mode: string, value: unknown, expected: number | null = null) =>
      (await db.query<{ r: Record<string, unknown> }>(
        'select public.save_user_mode_state($1, $2::jsonb, $3::bigint) as r',
        [mode, JSON.stringify(value), expected],
      )).rows[0]!.r

    const first = await saved('fieldlab', payload)
    expect(first.status).toBe('saved')
    expect(first.revision).toBe(1)
    const gauge = await saved('gauge', { checkIns: { '2026-12-25': { date: '2026-12-25', sleep: 2, energy: 2, freshness: 3 } } })
    expect(gauge.revision).toBe(1)

    const own = await db.query<{ mode_id: string; payload: unknown; revision: number }>(
      'select mode_id, payload, revision from public.user_mode_state order by mode_id',
    )
    expect(own.rows.map(row => row.mode_id)).toEqual(['fieldlab', 'gauge'])
    expect(own.rows[0]?.payload).toEqual(payload)
    expect(own.rows[0]?.revision).toBe(1)

    // Stale writes get a conflict with the current server copy instead of clobbering it.
    const stale = await saved('fieldlab', { experiments: [] }, 0)
    expect(stale.status).toBe('conflict')
    expect(stale.payload).toEqual(payload)
    expect(stale.revision).toBe(1)

    // Valid expected revision replaces only that mode's payload and bumps revision.
    const second = await saved('fieldlab', { experiments: [] }, 1)
    expect(second.status).toBe('saved')
    expect(second.revision).toBe(2)
    const after = await db.query<{ payload: unknown; mode_id: string }>(
      `select mode_id, payload from public.user_mode_state where mode_id = 'fieldlab'`,
    )
    expect(after.rows).toEqual([{ mode_id: 'fieldlab', payload: { experiments: [] } }])

    // Invalid payload shapes and unknown modes are refused.
    await expectRejected(db.query(
      `select public.save_user_mode_state('fieldlab', '[]'::jsonb, null)`,
    ))
    await expectRejected(db.query(
      `select public.save_user_mode_state('not-a-mode', $1::jsonb, null)`,
      [JSON.stringify(payload)],
    ))

    // Direct table writes are revoked; another user cannot read or touch A's rows.
    await expectRejected(db.query(
      `insert into public.user_mode_state (mode_id, payload) values ('gauge', $1)`,
      [JSON.stringify(payload)],
    ))
    await signInAs(db, USER_B)
    expect((await db.query('select * from public.user_mode_state')).rows).toEqual([])
    const bDelete = await db.query<{ r: Record<string, unknown> }>(
      `select public.delete_user_mode_state('fieldlab', 2) as r`,
    )
    expect(bDelete.rows[0]!.r).toEqual({ status: 'deleted' })
    const remaining = await queryAsSuperuser<{ user_id: string; mode_id: string }>(
      db, 'select user_id, mode_id from public.user_mode_state order by mode_id',
    )
    expect(remaining).toEqual([
      { user_id: USER_A, mode_id: 'fieldlab' },
      { user_id: USER_A, mode_id: 'gauge' },
    ])

    // Stale delete conflicts; matching revision removes one mode without affecting others.
    await signInAs(db, USER_A)
    const staleDelete = await db.query<{ r: Record<string, unknown> }>(
      `select public.delete_user_mode_state('fieldlab', 1) as r`,
    )
    expect(staleDelete.rows[0]!.r.status).toBe('conflict')
    const deleted = await db.query<{ r: Record<string, unknown> }>(
      `select public.delete_user_mode_state('fieldlab', 2) as r`,
    )
    expect(deleted.rows[0]!.r).toEqual({ status: 'deleted' })
    const left = await db.query<{ mode_id: string }>('select mode_id from public.user_mode_state')
    expect(left.rows).toEqual([{ mode_id: 'gauge' }])
    await queryAsSuperuser(db, 'delete from public.user_mode_state')
  })
})

describe('hidden exercises migration', () => {
  it('lets a user hide someone else’s exercise for themselves only', async () => {
    await signInAs(db, USER_B)
    const shared = await insertExercise('Bob shared row')

    await signInAs(db, USER_A)
    await db.query('insert into public.hidden_exercises (exercise_id) values ($1)', [shared])
    await expectRejected(db.query('insert into public.hidden_exercises (exercise_id) values ($1)', [shared]))
    expect((await db.query('select exercise_id from public.hidden_exercises')).rows).toHaveLength(1)
    // The exercise itself is untouched and still visible.
    expect((await db.query('select id from public.exercise_library where id = $1 and archived_at is null', [shared])).rows).toHaveLength(1)

    // B sees no hidden rows and cannot hide on A's behalf or unhide A's row.
    await signInAs(db, USER_B)
    expect((await db.query('select * from public.hidden_exercises')).rows).toEqual([])
    await expectRejected(db.query('insert into public.hidden_exercises (user_id, exercise_id) values ($1, $2)', [USER_A, shared]))
    await db.query('delete from public.hidden_exercises')
    const left = await queryAsSuperuser<{ user_id: string }>(db, 'select user_id from public.hidden_exercises')
    expect(left).toEqual([{ user_id: USER_A }])

    // A can unhide.
    await signInAs(db, USER_A)
    await db.query('delete from public.hidden_exercises where exercise_id = $1', [shared])
    expect((await db.query('select * from public.hidden_exercises')).rows).toEqual([])
  })
})


describe('exercise metadata migration', () => {
  it('adds structured metadata with shape limits and a partial unique slug index', async () => {
    await signInAs(db, USER_A)
    const created = await db.query<{ id: number }>(
      `insert into public.exercise_library
         (name, slug, primary_muscles, secondary_muscles, equipment, difficulty, instructions, aliases)
       values ('Metadata Press', 'metadata-press', array['chest'], array['triceps'],
               array['barbell'], 'intermediate', array['Press up.'], array['bench press'])
       returning id::bigint as id`,
    )
    const id = Number(created.rows[0]!.id)
    const stored = await queryAsSuperuser<{
      slug: string; primary_muscles: string[]; difficulty: string; is_starter: boolean
    }>(db, `select slug, primary_muscles, difficulty, is_starter from public.exercise_library where id = $1`, [id])
    expect(stored).toEqual([{
      slug: 'metadata-press',
      primary_muscles: ['chest'],
      difficulty: 'intermediate',
      is_starter: false,
    }])

    // Slug is unique only when present, across users.
    await signInAs(db, USER_B)
    await expectRejected(db.query(
      `insert into public.exercise_library (name, slug) values ('Duplicate Slug', 'metadata-press')`,
    ))
    // Multiple null slugs remain allowed.
    await db.query(`insert into public.exercise_library (name) values ('Null slug one')`)
    await db.query(`insert into public.exercise_library (name) values ('Null slug two')`)

    await signInAs(db, USER_A)
    await expectRejected(db.query(
      `insert into public.exercise_library (name, slug) values ('Bad slug', 'Bad Slug')`,
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, difficulty) values ('Bad difficulty', 'expert')`,
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, primary_muscles) values ('Too many muscles', $1::text[])`,
      [Array.from({ length: 9 }, (_, i) => `muscle-${i}`)],
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, instructions) values ('Too many steps', $1::text[])`,
      [Array.from({ length: 31 }, (_, i) => `step ${i}`)],
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, aliases) values ('Too many aliases', $1::text[])`,
      [Array.from({ length: 21 }, (_, i) => `alias-${i}`)],
    ))

    await db.query(`delete from public.exercise_library where id = $1`, [id])
    await queryAsSuperuser(db, `delete from public.exercise_library where name in ('Null slug one', 'Null slug two')`)
  })

  it('keeps starter rows read-only for authenticated users', async () => {
    const starter = await queryAsSuperuser<{ id: number }>(
      db,
      `insert into public.exercise_library
         (name, slug, created_by, is_starter, primary_muscles, difficulty)
       values ('Starter Press', 'starter-press', null, true, array['chest'], 'beginner')
       returning id::bigint as id`,
    )
    const starterId = Number(starter[0]!.id)

    await signInAs(db, USER_A)
    const visible = await db.query(`select id from public.exercise_library where id = $1`, [starterId])
    expect(visible.rows).toHaveLength(1)

    const updated = await db.query(
      `update public.exercise_library set name = 'Hacked starter' where id = $1 returning id`,
      [starterId],
    )
    expect(updated.rows).toHaveLength(0)
    const deleted = await db.query(
      `delete from public.exercise_library where id = $1 returning id`,
      [starterId],
    )
    expect(deleted.rows).toHaveLength(0)

    // Authenticated users cannot create starter rows or convert their own row.
    await expectRejected(db.query(
      `insert into public.exercise_library (name, is_starter) values ('Fake starter', true)`,
    ))
    const own = await insertExercise('Own to convert')
    await expectRejected(db.query(
      `update public.exercise_library set is_starter = true where id = $1`,
      [own],
    ))

    const unchanged = await queryAsSuperuser<{ name: string; is_starter: boolean }>(
      db,
      `select name, is_starter from public.exercise_library where id = $1`,
      [starterId],
    )
    expect(unchanged).toEqual([{ name: 'Starter Press', is_starter: true }])
    await queryAsSuperuser(db, `delete from public.exercise_library where id = $1`, [starterId])
    await signInAs(db, USER_A)
    await db.query(`delete from public.exercise_library where id = $1`, [own])
  })
})

describe('body measurements migration', () => {
  it('stores canonical values privately with range, unit and idempotency checks', async () => {
    const id = '10000000-0000-4000-8000-000000000101'
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.body_measurements
         (id, measured_on, metric, value, secondary_value, unit, side, note, client_mutation_id)
       values ($1::uuid, '2026-12-31', 'bodyweight', 72.5, null, 'kg', null, 'Morning', $1::text)`,
      [id],
    )
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, note)
       values ('2026-12-31', 'waist', 82, 'cm', 'At navel')`,
    )

    // Same client mutation id is rejected for the same user (idempotency guard).
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, client_mutation_id)
       values ('2026-12-30', 'hips', 98, 'cm', $1)`,
      [id],
    ))
    // Range, unit, metric, side, note and date checks.
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'bodyweight', 10, 'kg')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'bodyweight', 72, 'lb')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'bodyweight', 72, 'cm')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'body_fat', 100, '%')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'blood_pressure', 120, 'kg')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, side)
       values ('2026-12-31', 'waist', 80, 'cm', 'middle')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, note)
       values ('2026-12-31', 'chest', 100, 'cm', $1)`,
      ['x'.repeat(501)],
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('1800-01-01', 'hips', 95, 'cm')`,
    ))

    // Updates stay within the owner's rows and checks still apply.
    await db.query(
      `update public.body_measurements set value = 73, client_mutation_id = $1::text, secondary_value = 10 where id = $1::uuid`,
      [id],
    )
    await expectRejected(db.query(
      `update public.body_measurements set value = 999 where id = $1`,
      [id],
    ))

    await signInAs(db, USER_B)
    expect((await db.query('select * from public.body_measurements')).rows).toEqual([])
    const bDelete = await db.query('delete from public.body_measurements returning id')
    expect(bDelete.rows).toHaveLength(0)
    await expectRejected(db.query(
      `insert into public.body_measurements (user_id, measured_on, metric, value, unit)
       values ($1, '2026-12-31', 'bodyweight', 80, 'kg')`,
      [USER_A],
    ))
    // Another user may reuse the same client mutation id.
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, client_mutation_id)
       values ('2026-12-31', 'chest', 100, 'cm', $1)`,
      [id],
    )

    await signInAs(db, USER_A)
    await db.query('delete from public.body_measurements where id = $1', [id])
    await db.query('delete from public.body_measurements')
    expect((await db.query('select * from public.body_measurements')).rows).toEqual([])
    await queryAsSuperuser(db, 'delete from public.body_measurements')
  })

  it('cascades records when the owner deletes their account and exposes the metric/date index', async () => {
    const temp = '66666666-6666-4666-8666-666666666666'
    await queryAsSuperuser(db, `insert into auth.users (id, email) values ($1, 'body@example.com')`, [temp])
    await signInAs(db, temp)
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('2026-12-31', 'bodyweight', 70, 'kg')`,
    )
    await db.query('select public.delete_my_account()')
    expect((await queryAsSuperuser(db, 'select id from public.body_measurements where user_id = $1', [temp]))).toEqual([])

    const indexes = await queryAsSuperuser<{ indexname: string }>(
      db,
      `select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'body_measurements'
        order by indexname`,
    )
    expect(indexes.map(row => row.indexname)).toContain('body_measurements_user_metric_date_idx')
    expect(indexes.map(row => row.indexname)).toContain('body_measurements_client_mutation_idx')
  })
})
