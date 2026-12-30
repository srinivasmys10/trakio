#!/usr/bin/env node
// Synthetic large-table load test for the app-owned Postgres data.
// Seeds thousands of exercises, workout slots, feature requests and strength
// sessions/sets in embedded Postgres (PGlite), runs the paged reads the app
// uses, and fails if any representative query exceeds the generous local
// budget.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations')
const USER = '99999999-9999-4999-8999-999999999999'
const BUDGET_MS = Number(process.env.LOAD_BUDGET_MS || 5000)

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
returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets (id), name text not null, owner uuid
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text)
returns text[] language sql immutable as $$ select string_to_array(name, '/'); $$;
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

async function main() {
  const db = new PGlite()
  await db.exec(STUB_SQL)
  for (const file of readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
  }
  await db.query(`insert into auth.users (id, email) values ($1, 'load@example.com')`, [USER])
  await db.exec(`
    insert into public.exercise_library (name, description, default_sets, default_reps, sort_order)
    select 'Exercise ' || n, 'Synthetic description ' || n, 3, '8-12', n
      from generate_series(1, 5000) n;
    insert into public.workout_plans (user_id, week_start, weekday, exercise_id, sort_order)
    select '${USER}',
           date '2025-01-06' + ((n / 7)::int * 7),
           ((array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])[(n % 7) + 1])::weekday,
           ((n % 5000) + 1)::bigint,
           n % 10
      from generate_series(0, 49999) n;
    insert into public.free_runs (user_id, run_date, distance_m, duration_s, notes)
    select '${USER}', date '2025-01-01' + (n % 365), 5000 + (n % 1000), 1500 + (n % 300), 'Load run ' || n
      from generate_series(1, 5000) n;
    alter table public.feature_requests disable trigger feature_requests_rate_limit;
    insert into public.feature_requests (body, created_by, created_at)
    select 'Load request ' || lpad(n::text, 4, '0'), '${USER}',
           timestamptz '2025-01-01T00:00:00Z' + (n || ' seconds')::interval
      from generate_series(1, 2000) n;
    alter table public.feature_requests enable trigger feature_requests_rate_limit;

    insert into public.strength_sessions (
      id, user_id, client_mutation_id, name, started_at, ended_at, duration_s,
      timezone, local_date, is_deload, source, client_updated_at
    )
    select
      ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
      '${USER}',
      'load-' || n,
      'Load session ' || n,
      timestamptz '2021-01-01T06:00:00Z' + (n || ' hours')::interval,
      timestamptz '2021-01-01T06:00:00Z' + (n || ' hours')::interval + interval '45 minutes',
      2700,
      'UTC',
      (timestamptz '2021-01-01T06:00:00Z' + (n || ' hours')::interval)::date,
      false,
      'manual',
      timestamptz '2021-01-01T06:00:00Z' + (n || ' hours')::interval + interval '45 minutes'
    from generate_series(1, 2000) n;

    insert into public.strength_session_exercises (
      id, user_id, session_id, exercise_id, exercise_name, position, rest_s
    )
    select
      ('20000000-0000-4000-8000-' || lpad(m::text, 12, '0'))::uuid,
      '${USER}',
      ('10000000-0000-4000-8000-' || lpad((((m - 1) / 2) + 1)::text, 12, '0'))::uuid,
      el.id,
      el.name,
      (m - 1) % 2,
      120
    from generate_series(1, 4000) m
    join public.exercise_library el
      on el.id = 1 + (((((m - 1) / 2) + ((m - 1) % 2) * 5) % 20));

    insert into public.strength_sets (
      id, user_id, session_exercise_id, position, reps, weight_kg, set_kind, rpe
    )
    select
      ('30000000-0000-4000-8000-' || lpad(k::text, 12, '0'))::uuid,
      '${USER}',
      ('20000000-0000-4000-8000-' || lpad((((k - 1) / 5) + 1)::text, 12, '0'))::uuid,
      (k - 1) % 5,
      5 + ((k - 1) % 8),
      40 + ((k - 1) % 60),
      'working',
      8.0
    from generate_series(1, 20000) k;
  `)

  const timings = []
  async function measure(name, fn) {
    const start = performance.now()
    const result = await fn()
    const ms = performance.now() - start
    timings.push({ name, ms, result })
  }

  await db.exec(`select set_config('request.jwt.claim.sub', '${USER}', false)`)
  await measure('exercise page (offset 4000, 200 rows)', async () => {
    const r = await db.query(
      `select id, name from public.exercise_library
        where archived_at is null order by sort_order asc, id asc limit 200 offset 4000`,
    )
    return r.rows.length
  })
  await measure('week slots (7 days from 50k rows)', async () => {
    const r = await db.query(
      `select id from public.workout_plans
        where user_id = $1 and week_start between '2025-06-02' and '2025-06-08'`, [USER],
    )
    return r.rows.length
  })
  await measure('run history page (200 from 5k runs)', async () => {
    const r = await db.query(
      `select id from public.free_runs where user_id = $1
        order by run_date desc, id desc limit 200`, [USER],
    )
    return r.rows.length
  })
  await measure('feature request page (50 of 2k via RPC)', async () => {
    await db.exec('set role authenticated')
    const r = await db.query('select id from public.list_feature_requests(null, null, 50)')
    await db.exec('reset role')
    return r.rows.length
  })
  await measure('strength recent sessions page (100 of 2k with sets)', async () => {
    const r = await db.query(
      `select s.id, e.id as exercise_row_id, st.id as set_id
         from (
           select id, started_at
             from public.strength_sessions
            where user_id = $1
            order by started_at desc, id desc
            limit 100
         ) s
         left join public.strength_session_exercises e
           on e.session_id = s.id and e.user_id = $1
         left join public.strength_sets st
           on st.session_exercise_id = e.id and st.user_id = $1`, [USER],
    )
    return r.rows.length
  })
  await measure('strength session hydration (1 session, 2 exercises, 10 sets)', async () => {
    const r = await db.query(
      `select s.id, e.id as exercise_row_id, st.id as set_id
         from public.strength_sessions s
         left join public.strength_session_exercises e
           on e.session_id = s.id and e.user_id = s.user_id
         left join public.strength_sets st
           on st.session_exercise_id = e.id and st.user_id = s.user_id
        where s.user_id = $1 and s.id = $2
        order by e.position, st.position`, [USER, '10000000-0000-4000-8000-000000002000'],
    )
    return r.rows.length
  })
  await measure('strength exercise history (500 sets for one exercise)', async () => {
    const r = await db.query(
      `select s.id, s.started_at, st.weight_kg, st.reps
         from public.strength_sessions s
         join public.strength_session_exercises e
           on e.session_id = s.id and e.user_id = s.user_id
         join public.strength_sets st
           on st.session_exercise_id = e.id and st.user_id = s.user_id
        where s.user_id = $1 and e.exercise_id = $2
        order by s.started_at desc, s.id desc
        limit 500`, [USER, 1],
    )
    return r.rows.length
  })
  await measure('strength aggregate (30-day volume and sets)', async () => {
    const r = await db.query(
      `select count(distinct s.id) as sessions,
              count(st.id) as sets,
              coalesce(sum(st.reps * st.weight_kg), 0) as volume
         from public.strength_sessions s
         join public.strength_session_exercises e
           on e.session_id = s.id and e.user_id = s.user_id
         join public.strength_sets st
           on st.session_exercise_id = e.id and st.user_id = s.user_id
        where s.user_id = $1
          and s.started_at >= timestamptz '2021-01-01T06:00:00Z' + interval '1800 hours'
          and st.set_kind <> 'warmup'`, [USER],
    )
    return Number(r.rows[0].sets)
  })

  let failed = false
  for (const t of timings) {
    const ok = t.ms <= BUDGET_MS
    failed ||= !ok
    console.log(`${ok ? 'PASS' : 'FAIL'} ${t.name}: ${t.ms.toFixed(1)} ms (${t.result} rows, budget ${BUDGET_MS} ms)`)
  }
  await db.close()
  if (failed) process.exit(1)
}

await main()
