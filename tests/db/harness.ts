import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

/**
 * Minimal stand-ins for the Supabase-managed schemas/roles so the committed
 * migrations can run against an embedded Postgres (PGlite) without Docker.
 * `auth.uid()` reads the same session setting the RLS policies expect.
 */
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

-- Supabase grants these to the API roles by default.
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

-- Tables the baseline migration is expected to drop if they exist.
create table public.meal_library (id bigint primary key);
create table public.meal_library_ingredients (id bigint primary key);
create table public.meal_plans (id bigint primary key);
create table public.training_progress (id bigint primary key);
create table public.gym_exercises (id bigint primary key);
create table public.gym_splits (id bigint primary key);
`

export const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations')

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
}

export interface CreateTestDbOptions {
  /** Hook invoked after the named migration file is applied. */
  afterMigration?: (file: string, db: PGlite) => Promise<void>
}

/** Applies every migration in filename order to a fresh embedded Postgres. */
export async function createTestDb(options: CreateTestDbOptions = {}): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(STUB_SQL)
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
    if (options.afterMigration) await options.afterMigration(file, db)
  }
  return db
}

/** Switches the connection to the `authenticated` role with the given user id. */
export async function signInAs(db: PGlite, userId: string): Promise<void> {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
  await db.exec('set role authenticated')
}

export async function queryAsSuperuser<T = Record<string, unknown>>(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await db.exec('reset role')
  const result = await db.query<T>(sql, params)
  return result.rows
}

export async function expectRejected(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    return error as Error
  }
  throw new Error('Expected statement to be rejected, but it succeeded')
}
