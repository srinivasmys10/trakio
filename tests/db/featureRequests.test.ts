import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Feature requests (migrations 20261230000000_feature_requests.sql) ──────

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data)
     values ($1, 'a@example.com', '{}'), ($2, 'b@example.com', '{}')`,
    [USER_A, USER_B],
  )
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await queryAsSuperuser(db, 'delete from public.feature_requests')
})

describe('feature_requests', () => {
  it('lets signed-in users submit their own requests and read everyone’s', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string; created_by: string }>(
      `insert into public.feature_requests (body) values ('Add a weekly mileage goal') returning id, created_by`,
    )
    expect(inserted.rows[0]?.created_by).toBe(USER_A)

    await signInAs(db, USER_B)
    await db.query(`insert into public.feature_requests (body) values ('Let me hide old runs')`)
    const rows = await db.query<{ body: string; created_by: string }>(
      `select body, created_by from public.feature_requests order by created_at, body`,
    )
    expect(rows.rows).toHaveLength(2)
    expect(rows.rows.map(row => row.body)).toEqual(['Add a weekly mileage goal', 'Let me hide old runs'])
    expect(rows.rows.find(row => row.body === 'Let me hide old runs')?.created_by).toBe(USER_B)
  })

  it('rejects spoofing another user as the creator', async () => {
    await signInAs(db, USER_A)
    await expectRejected(db.query(
      `insert into public.feature_requests (body, created_by) values ('Pretend to be B', $1)`,
      [USER_B],
    ))
    expect(await queryAsSuperuser(db, 'select 1 from public.feature_requests')).toEqual([])
  })

  it('rejects blank and oversized bodies', async () => {
    await signInAs(db, USER_A)
    await expectRejected(db.query(`insert into public.feature_requests (body) values ('   ')`))
    await expectRejected(db.query(
      `insert into public.feature_requests (body) values (repeat('x', 2001))`,
    ))
  })

  it('keeps requests append-only through the API', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string }>(
      `insert into public.feature_requests (body) values ('Keep me') returning id`,
    )
    const id = inserted.rows[0]!.id
    await expectRejected(db.query(
      `update public.feature_requests set body = 'Changed' where id = $1`, [id],
    ))
    await expectRejected(db.query(`delete from public.feature_requests where id = $1`, [id]))
    expect(await queryAsSuperuser(db, 'select body from public.feature_requests')).toEqual([{ body: 'Keep me' }])
  })

  it('blocks anonymous reads and writes', async () => {
    await queryAsSuperuser(db, `insert into public.feature_requests (body, created_by) values ('Private?', $1)`, [USER_A])
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role anon')
    await expectRejected(db.query('select body from public.feature_requests'))
    await expectRejected(db.query(`insert into public.feature_requests (body) values ('anon request')`))
  })

  it('removes a user’s requests when the account is deleted', async () => {
    await queryAsSuperuser(db, `insert into public.feature_requests (body, created_by) values ('A request', $1)`, [USER_A])
    await queryAsSuperuser(db, `delete from auth.users where id = $1`, [USER_A])
    expect(await queryAsSuperuser(db, 'select body from public.feature_requests')).toEqual([])
    // Put the test user back for any tests that run after this one.
    await queryAsSuperuser(db,
      `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'a@example.com', '{}')`,
      [USER_A],
    )
  })
})
