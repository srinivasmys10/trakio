import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('gym_places migration and RLS', () => {
  let db: PGlite

  beforeAll(async () => {
    db = await createTestDb()
    await db.query('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [
      USER_A, 'a@example.com', USER_B, 'b@example.com',
    ])
  })

  afterAll(async () => {
    await db.close()
  })

  it('stores valid places and validates JSON/array constraints', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string; name: string }>(
      `insert into gym_places (name, equipment, plates, bar_kg, dumbbells_kg)
       values ('Home', array['barbell','dumbbell'], '[25, 20, 2.5]'::jsonb, 20, array[10, 20]::numeric[])
       returning id, name`,
    )
    expect(inserted.rows[0].name).toBe('Home')

    expect(await expectRejected(db.query(`insert into gym_places (name, plates) values ('Bad', '[501]'::jsonb)`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, plates) values ('Bad', '[-5]'::jsonb)`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, plates) values ('Bad', '["heavy"]'::jsonb)`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, plates) values ('Bad', 'null'::jsonb)`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, equipment) values ('Bad', array['spaceship'])`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, equipment) values ('', array['barbell'])`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, bar_kg) values ('Bad', -1)`))).toBeInstanceOf(Error)
    expect(await expectRejected(db.query(`insert into gym_places (name, dumbbells_kg) values ('Bad', array[0]::numeric[])`))).toBeInstanceOf(Error)
  })

  it('enforces owner-only RLS for select, update and delete', async () => {
    const rows = await queryAsSuperuser<{ id: string }>(db, `select id from gym_places where user_id = $1`, [USER_A])
    const placeId = rows[0].id

    await signInAs(db, USER_B)
    const visible = await db.query('select id from gym_places')
    expect(visible.rows).toHaveLength(0)
    const updated = await db.query(`update gym_places set name = 'Stolen' where id = $1 returning id`, [placeId])
    expect(updated.rows).toHaveLength(0)
    const deleted = await db.query('delete from gym_places where id = $1 returning id', [placeId])
    expect(deleted.rows).toHaveLength(0)
    expect(await expectRejected(db.query(
      `insert into gym_places (id, user_id, name) values (gen_random_uuid(), $1, 'Forged')`,
      [USER_A],
    ))).toBeInstanceOf(Error)
    const own = await db.query(`insert into gym_places (name) values ('B gym') returning id`)
    expect(own.rows).toHaveLength(1)

    await signInAs(db, USER_A)
    const canUpdate = await db.query(`update gym_places set name = 'Home updated' where id = $1 returning name`, [placeId])
    expect(canUpdate.rows[0].name).toBe('Home updated')
  })

  it('caps places per user at 20', async () => {
    await signInAs(db, USER_B)
    await db.query('delete from gym_places')
    for (let i = 0; i < 20; i += 1) {
      await db.query(`insert into gym_places (name) values ($1)`, [`Place ${i}`])
    }
    const error = await expectRejected(db.query(`insert into gym_places (name) values ('Place 21')`))
    expect(error.message).toContain('20 gym places')
    // Updating an existing row at the cap still works.
    const updated = await db.query(`update gym_places set name = 'Renamed' where name = 'Place 0' returning name`)
    expect(updated.rows[0].name).toBe('Renamed')
  })
})
