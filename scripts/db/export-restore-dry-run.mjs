#!/usr/bin/env node
// Export/restore dry run for the app-owned Postgres data.
// Applies every migration to embedded Postgres (PGlite), seeds realistic rows,
// exports all `public` table rows as JSON, restores them into a fresh migrated
// database (with the same auth users pre-restored, mimicking a Supabase Auth
// migration) and verifies every table matches. No Docker or Supabase stack is
// required.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations')
const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

const AUTH_USERS = [
  { id: USER_A, email: 'alice@example.com', metadata: { username: 'Alice_1' } },
  { id: USER_B, email: 'bob@example.com', metadata: {} },
]

// Minimal stand-ins for the Supabase-managed schemas/roles, identical in
// spirit to tests/db/harness.ts.
const STUB_SQL = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets (id),
  name text not null,
  owner uuid
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(name, '/');
$$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

create table public.meal_library (id bigint primary key);
create table public.meal_library_ingredients (id bigint primary key);
create table public.meal_plans (id bigint primary key);
create table public.training_progress (id bigint primary key);
create table public.gym_exercises (id bigint primary key);
create table public.gym_splits (id bigint primary key);
`

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
}

async function insertAuthUsers(db, users) {
  for (const user of users) {
    await db.query(
      'insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)',
      [user.id, user.email, JSON.stringify(user.metadata)],
    )
  }
}

async function createMigratedDb({ seedAuthBeforeMigrations = false } = {}) {
  const db = new PGlite()
  await db.exec(STUB_SQL)
  if (seedAuthBeforeMigrations) await insertAuthUsers(db, AUTH_USERS)
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
  }
  return db
}

async function insertSampleData(db) {
  await db.query(
    `update public.user_profiles set preferred_mode = 'fieldlab', week_split = $1::jsonb where id = $2`,
    [JSON.stringify({ v: 1, days: { Monday: { enabled: true, focuses: ['push'], count: 4 } } }), USER_A],
  )

  const exerciseA = (await db.query(
    `insert into public.exercise_library
       (name, description, exercise_type, impact_areas, default_sets, default_reps, sort_order, created_by, client_mutation_id)
     values ('Push-up', 'Chest and triceps', 'upper_body', $1, 3, '8-12', 1, $2, 'seed-ex-1')
     returning id`,
    [['chest', 'triceps'], USER_A],
  )).rows[0].id

  const exerciseB = (await db.query(
    `insert into public.exercise_library
       (name, description, exercise_type, impact_areas, default_sets, default_reps, sort_order, created_by, archived_at)
     values ('Squat', 'Legs', 'lower_body', $1, 4, '6-10', 2, $2, now())
     returning id`,
    [['quads'], USER_B],
  )).rows[0].id

  await db.query(
    `insert into public.workout_plans
       (user_id, week_start, weekday, exercise_id, custom_sets, custom_reps, notes, sort_order, completed_at, client_mutation_id)
     values ($1, '2026-12-21', 'Monday', $2, 4, '6', 'Warm up first', 1, '2026-12-21T08:00:00Z', 'seed-slot-1')`,
    [USER_A, exerciseA],
  )
  await db.query(
    `insert into public.workout_day_completions (user_id, week_start, weekday, completed_at)
     values ($1, '2026-12-21', 'Monday', '2026-12-21T08:05:00Z')`,
    [USER_A],
  )
  await db.query(
    `insert into public.marathon_completions (user_id, plan_id, date) values ($1, 'sub-3-30', '2026-12-20')`,
    [USER_A],
  )
  await db.query(
    `insert into public.exercise_favourites (user_id, exercise_id) values ($1, $2)`,
    [USER_A, exerciseA],
  )
  await db.query(
    `insert into public.marathon_run_logs (user_id, plan_id, date, distance_m, duration_s, notes)
     values ($1, 'sub-3-30', '2026-12-20', 12000, 3600, 'Easy long run')`,
    [USER_A],
  )
  await db.query(
    `insert into public.arcade_xp_events (user_id, ref_key, kind, xp, earned_on)
     values ($1, 's:2026-12-21:Monday:slot', 'strength_slot', 25, '2026-12-21')`,
    [USER_A],
  )
  await db.query(
    `insert into public.running_enrollments (user_id, plan_id, start_date, progress_key)
     values ($1, '5k-8', '2026-12-21', '5k-8@2026-12-21')`,
    [USER_A],
  )
  await db.query(
    `insert into public.free_runs (user_id, run_date, distance_m, duration_s, notes)
     values ($1, '2026-12-24', 5000, 1500, 'Park loop')`,
    [USER_A],
  )
  // Rich run activity with splits, stream and its free_runs mirror, plus a tombstone.
  const runId = 'aaaaaaaa-0000-4000-8000-000000000001'
  await db.query(
    `insert into public.run_activities
       (id, user_id, title, notes, rpe, started_at, timezone, local_date, elapsed_s, moving_s, distance_m,
        elevation_gain_m, source, recording_platform, has_route, route_bounds, gps_quality, client_updated_at)
     values ($1, $2, 'Morning Run', 'Track session', 6, '2026-12-26T19:30:00Z', 'Australia/Sydney', '2026-12-27',
             1900, 1800, 5012, 12.5, 'phone', 'android', true, $3::jsonb, $4::jsonb, '2026-12-26T20:05:00Z')`,
    [runId, USER_A, JSON.stringify({ minLat: -33.9, minLon: 151.2, maxLat: -33.89, maxLon: 151.21 }), JSON.stringify({ medianAccuracyM: 4.2 })],
  )
  await db.query(
    `insert into public.run_activity_splits
       (activity_id, user_id, split_index, start_ms, end_ms, distance_m, elapsed_ms, moving_ms, pace_s_per_km, is_partial)
     values ($1, $2, 1, 0, 355000, 1000, 355000, 355000, 355, false),
            ($1, $2, 2, 355000, 380000, 12, 25000, 20000, 1666.7, true)`,
    [runId, USER_A],
  )
  await db.query(
    `insert into public.run_activity_streams (activity_id, user_id, encoding, data, sample_count, byte_size, sha256)
     values ($1, $2, 'base64-json-v1', 'eyJ2ZXJzaW9uIjoxfQ==', 0, 13, null)`,
    [runId, USER_A],
  )
  await db.query(
    `insert into public.free_runs (user_id, ref, run_date, distance_m, duration_s, notes)
     values ($1, $2, '2026-12-27', 5012, 1800, 'Track session')`,
    [USER_A, runId],
  )
  await db.query(
    `insert into public.run_activity_tombstones (user_id, activity_id) values ($1, 'aaaaaaaa-0000-4000-8000-0000000000ff')`,
    [USER_A],
  )
  await db.query(
    `insert into public.saved_week_splits (user_id, name, days)
     values ($1, 'Strength block', $2::jsonb)`,
    [USER_A, JSON.stringify({ Monday: { enabled: true, focuses: ['push'], count: 4 } })],
  )
  await db.query(
    `insert into public.hidden_exercises (user_id, exercise_id) values ($1, $2)`,
    [USER_A, exerciseB],
  )
  await db.query(
    `insert into public.user_mode_state (user_id, mode_id, payload)
     values ($1, 'fieldlab', $2::jsonb)`,
    [USER_A, JSON.stringify({ experiments: [{ id: 'exp_1', name: 'Dawn vs Dusk' }] })],
  )
}

async function listTables(db) {
  const result = await db.query(
    `select table_name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
      order by table_name`,
  )
  return result.rows.map(row => row.table_name)
}

function quoteIdent(name) {
  return `"${String(name).replaceAll('"', '""')}"`
}

async function exportTableRows(db, table) {
  const result = await db.query(
    `select row_to_json(t)::text as row
       from public.${quoteIdent(table)} t
      order by row_to_json(t)::text`,
  )
  return result.rows.map(row => row.row)
}

async function foreignKeyOrder(db, tables) {
  const result = await db.query(
    `select child.relname as child, parent.relname as parent
       from pg_constraint c
       join pg_class child on child.oid = c.conrelid
       join pg_namespace cn on cn.oid = child.relnamespace
       join pg_class parent on parent.oid = c.confrelid
       join pg_namespace pn on pn.oid = parent.relnamespace
      where c.contype = 'f' and cn.nspname = 'public' and pn.nspname = 'public'`,
  )
  const deps = new Map(tables.map(table => [table, new Set()]))
  for (const { child, parent } of result.rows) {
    if (child !== parent && deps.has(child) && deps.has(parent)) deps.get(child).add(parent)
  }
  const ordered = []
  const remaining = new Set(tables)
  while (remaining.size > 0) {
    const ready = [...remaining].filter(table => [...deps.get(table)].every(dep => !remaining.has(dep))).sort()
    if (ready.length === 0) throw new Error(`Foreign-key cycle among: ${[...remaining].join(', ')}`)
    ordered.push(...ready)
    for (const table of ready) remaining.delete(table)
  }
  return ordered
}

async function identityAlwaysTables(db) {
  const result = await db.query(
    `select table_name from information_schema.columns
      where table_schema = 'public' and is_identity = 'YES' and identity_generation = 'ALWAYS'`,
  )
  return new Set(result.rows.map(row => row.table_name))
}

async function sequenceColumns(db) {
  const result = await db.query(
    `select table_name, column_name, pg_get_serial_sequence('public.' || table_name, column_name) as sequence_name
       from information_schema.columns
      where table_schema = 'public'
        and (is_identity = 'YES' or column_default like 'nextval(%')
      order by table_name, column_name`,
  )
  return result.rows
}

async function restoreRows(db, orderedTables, exported) {
  const alwaysIdentity = await identityAlwaysTables(db)
  await db.exec('set session_replication_role = replica')
  try {
    for (const table of orderedTables) {
      const rows = exported.get(table) ?? []
      if (rows.length === 0) continue
      const overriding = alwaysIdentity.has(table) ? ' overriding system value' : ''
      for (const row of rows) {
        await db.query(
          `insert into public.${quoteIdent(table)}${overriding}
           select * from jsonb_populate_record(null::public.${quoteIdent(table)}, $1::jsonb)`,
          [row],
        )
      }
    }
  } finally {
    await db.exec('set session_replication_role = origin')
  }

  for (const { table_name: table, column_name: column, sequence_name: sequence } of await sequenceColumns(db)) {
    if (!sequence) continue
    const tableRef = `public.${quoteIdent(table)}`
    const columnRef = quoteIdent(column)
    await db.query(
      `select setval($1::regclass,
                      coalesce((select max(${columnRef}) from ${tableRef}), 1),
                      (select max(${columnRef}) from ${tableRef}) is not null)`,
      [sequence],
    )
  }
}

async function verifyAudioCleanup(db) {
  const column = await db.query(
    `select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'exercise_library' and column_name = 'audio_url'`,
  )
  const bucket = await db.query(`select id from storage.buckets where id = 'exercise-audio'`)
  const policies = await db.query(
    `select policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects' and policyname like 'exercise_audio_%'`,
  )
  if (column.rows.length || bucket.rows.length || policies.rows.length) {
    throw new Error('Audio schema cleanup failed: audio_url, bucket or policies still exist')
  }
}

async function main() {
  const source = await createMigratedDb()
  const target = await createMigratedDb({ seedAuthBeforeMigrations: true })
  try {
    await insertAuthUsers(source, AUTH_USERS)
    await insertSampleData(source)

    const tables = await listTables(source)
    const exported = new Map()
    let totalRows = 0
    for (const table of tables) {
      const rows = await exportTableRows(source, table)
      exported.set(table, rows)
      totalRows += rows.length
    }

    const orderedTables = await foreignKeyOrder(source, tables)
    await restoreRows(target, orderedTables, exported)

    for (const table of tables) {
      const before = exported.get(table) ?? []
      const after = await exportTableRows(target, table)
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        throw new Error(`Restored rows differ for public.${table} (${before.length} before, ${after.length} after)`)
      }
    }

    await verifyAudioCleanup(target)

    console.log(`Applied ${migrationFiles().length} migrations to source and target (PGlite).`)
    console.log(`Exported ${totalRows} rows from ${tables.length} public tables and restored them into a fresh database.`)
    for (const table of tables) {
      console.log(`  ${table}: ${(exported.get(table) ?? []).length} row(s) verified`)
    }
    console.log('Audio schema cleanup verified (no audio_url, exercise-audio bucket or storage policies).')
    console.log('Export/restore dry run passed.')
  } finally {
    await source.close()
    await target.close()
  }
}

await main()
