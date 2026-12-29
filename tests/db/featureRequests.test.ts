import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Feature requests (migrations 20261230000000 + 20261231000002) ───────────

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
  it('lets signed-in users submit their own requests and read them without exposing creator ids', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string; body: string }>(
      `insert into public.feature_requests (body) values ('Add a weekly mileage goal') returning id, body`,
    )
    expect(inserted.rows[0]?.body).toBe('Add a weekly mileage goal')
    await expectRejected(db.query('select created_by from public.feature_requests'))

    await signInAs(db, USER_B)
    await db.query(`insert into public.feature_requests (body) values ('Let me hide old runs')`)
    const rows = await db.query<{ id: string; body: string; created_at: string; mine: boolean }>(
      `select * from public.list_feature_requests(null, null, 20)`,
    )
    expect(rows.rows).toHaveLength(2)
    expect(rows.rows.map(row => row.body)).toEqual(['Let me hide old runs', 'Add a weekly mileage goal'])
    expect(rows.rows.map(row => row.mine)).toEqual([true, false])

    await signInAs(db, USER_A)
    const mine = await db.query<{ mine: boolean }>(
      `select mine from public.list_feature_requests(null, null, 20) order by created_at`,
    )
    expect(mine.rows.map(row => row.mine)).toEqual([true, false])
  })

  it('paginates newest first with a stable cursor', async () => {
    await queryAsSuperuser(db, `
      insert into public.feature_requests (body, created_by, created_at) values
        ('one', $1, '2026-12-27T10:00:00Z'),
        ('two', $1, '2026-12-27T10:01:00Z'),
        ('three', $1, '2026-12-27T10:02:00Z')
    `, [USER_A])
    await signInAs(db, USER_A)
    const first = await db.query<{ id: string; body: string; created_at: string }>(
      `select id, body, created_at from public.list_feature_requests(null, null, 2)`,
    )
    expect(first.rows.map(row => row.body)).toEqual(['three', 'two'])
    const cursor = first.rows[1]!
    const second = await db.query<{ body: string }>(
      `select body from public.list_feature_requests($1::timestamptz, $2::uuid, 2)`,
      [cursor.created_at, cursor.id],
    )
    expect(second.rows.map(row => row.body)).toEqual(['one'])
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

  it('rate limits submissions per user', async () => {
    await signInAs(db, USER_A)
    for (let i = 0; i < 5; i++) {
      await db.query(`insert into public.feature_requests (body) values ($1)`, [`Request ${i}`])
    }
    await expectRejected(db.query(`insert into public.feature_requests (body) values ('Too many')`))
    await signInAs(db, USER_B)
    await db.query(`insert into public.feature_requests (body) values ('B can still post')`)
  })

  it('keeps requests append-only except owner self-delete', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string }>(
      `insert into public.feature_requests (body) values ('Keep me') returning id`,
    )
    const id = inserted.rows[0]!.id
    await expectRejected(db.query(
      `update public.feature_requests set body = 'Changed' where id = $1`, [id],
    ))

    await signInAs(db, USER_B)
    const otherDelete = await db.query(`delete from public.feature_requests where id = $1 returning id`, [id])
    expect(otherDelete.rows).toHaveLength(0)

    await signInAs(db, USER_A)
    const ownDelete = await db.query(`delete from public.feature_requests where id = $1 returning id`, [id])
    expect(ownDelete.rows).toHaveLength(1)
  })

  it('lets service role moderate-delete and blocks authenticated callers', async () => {
    await queryAsSuperuser(db, `insert into public.feature_requests (body, created_by) values ('Spam', $1)`, [USER_A])
    await signInAs(db, USER_A)
    await expectRejected(db.query(`select public.moderate_delete_feature_request((select id from public.feature_requests))`))
    expect(await queryAsSuperuser(db, `select public.moderate_delete_feature_request(id) from public.feature_requests`)).toBeTruthy()
    expect(await queryAsSuperuser(db, 'select body from public.feature_requests')).toEqual([])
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
