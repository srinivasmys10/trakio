import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, queryAsSuperuser, signInAs } from './harness'

// Synthetic scale check for the tables that grow without bound per user or
// globally. It complements the startup benchmark (which uses a small fixture).

const USER = '88888888-8888-4888-8888-888888888888'

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(`insert into auth.users (id, email) values ($1, 'scale@example.com')`, [USER])
  await queryAsSuperuser(db, `
    insert into public.exercise_library (name, description, default_sets, default_reps, sort_order)
    select 'Exercise ' || n,
           'Synthetic description ' || n,
           3,
           '8-12',
           n
      from generate_series(1, 2000) n
  `)
  await queryAsSuperuser(db, `
    insert into public.workout_plans (user_id, week_start, weekday, exercise_id, sort_order)
    select $1,
           date '2026-01-05' + ((n / 7)::int * 7),
           ((array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])[(n % 7) + 1])::weekday,
           ((n % 2000) + 1)::bigint,
           n % 10
      from generate_series(0, 19999) n
  `, [USER])
  await queryAsSuperuser(db, 'alter table public.feature_requests disable trigger feature_requests_rate_limit')
  await queryAsSuperuser(db, `
    insert into public.feature_requests (body, created_by, created_at)
    select 'Synthetic request ' || lpad(n::text, 3, '0'),
           $1,
           timestamptz '2026-01-01T00:00:00Z' + (n || ' seconds')::interval
      from generate_series(1, 300) n
  `, [USER])
  await queryAsSuperuser(db, 'alter table public.feature_requests enable trigger feature_requests_rate_limit')
})

afterAll(async () => {
  await db?.close()
})

describe('synthetic large tables', () => {
  it('pages 300 feature requests with a stable cursor and no duplicates', async () => {
    await signInAs(db, USER)
    const seen = new Set<string>()
    let cursor: { created_at: string; id: string } | null = null
    for (let page = 0; page < 10; page++) {
      const result: { rows: Array<{ id: string; body: string; created_at: string; mine: boolean }> } = cursor
        ? await db.query(
          `select id, body, created_at, mine from public.list_feature_requests($1::timestamptz, $2::uuid, 50)`,
          [cursor.created_at, cursor.id],
        )
        : await db.query('select id, body, created_at, mine from public.list_feature_requests(null, null, 50)')
      expect(result.rows.length).toBeLessThanOrEqual(50)
      for (const row of result.rows) {
        expect(seen.has(row.id)).toBe(false)
        seen.add(row.id)
        expect(row.mine).toBe(true)
      }
      if (result.rows.length < 50) break
      const last = result.rows[result.rows.length - 1]!
      cursor = { created_at: last.created_at, id: last.id }
    }
    expect(seen.size).toBe(300)
  })

  it('reads a bounded exercise page and a 20k-row week range quickly', async () => {
    await signInAs(db, USER)
    const started = performance.now()
    const page = await db.query<{ id: number }>(
      `select id from public.exercise_library
        where archived_at is null
        order by sort_order asc, id asc
        limit 200 offset 1800`,
    )
    expect(page.rows).toHaveLength(200)
    const week = await db.query<{ count: string }>(
      `select count(*)::text as count from public.workout_plans
        where user_id = $1 and week_start between '2026-03-02' and '2026-03-08'`,
      [USER],
    )
    expect(Number(week.rows[0]?.count)).toBeGreaterThan(0)
    expect(performance.now() - started).toBeLessThan(5000)
  })
})
