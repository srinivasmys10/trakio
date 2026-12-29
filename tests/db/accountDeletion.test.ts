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

    await signInAs(db, keeper)
    await db.query(`insert into public.feature_requests (body) values ('Keep this request')`)

    await signInAs(db, tempUser)
    await db.query('select public.delete_my_account()')

    const gone = await queryAsSuperuser(db, 'select id from auth.users where id = $1', [tempUser])
    expect(gone).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.workout_day_completions where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.free_runs where user_id = $1', [tempUser])).toEqual([])
    expect(await queryAsSuperuser(db, 'select 1 from public.user_mode_state where user_id = $1', [tempUser])).toEqual([])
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
