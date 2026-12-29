import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

let db: PGlite
const USER_A = '66666666-6666-4666-8666-666666666666'
const USER_B = '77777777-7777-4777-8777-777777777777'

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email) values ($1, 'lib-a@example.com'), ($2, 'lib-b@example.com')`,
    [USER_A, USER_B],
  )
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await queryAsSuperuser(db, 'delete from public.exercise_library')
})

describe('exercise_library limits', () => {
  it('enforces length, cardinality and range constraints', async () => {
    await signInAs(db, USER_A)
    await expectRejected(db.query(`insert into public.exercise_library (name) values (repeat('x', 121))`))
    await expectRejected(db.query(`insert into public.exercise_library (name) values ('   ')`))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, description) values ('Plank', repeat('d', 2001))`,
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, impact_areas) values ('Plank', array_fill('a'::text, array[21]))`,
    ))
    await expectRejected(db.query(
      `insert into public.exercise_library (name, impact_areas) values ('Plank', array['', 'ok'])`,
    ))
    await expectRejected(db.query(`insert into public.exercise_library (name, default_sets) values ('Plank', 21)`))
    await expectRejected(db.query(`insert into public.exercise_library (name, default_reps) values ('Plank', repeat('9', 51))`))
    await expectRejected(db.query(`insert into public.exercise_library (name, sort_order) values ('Plank', 1000001)`))

    await db.query(
      `insert into public.exercise_library (name, description, impact_areas, default_sets, default_reps)
       values ('Plank', 'Core', array['core', 'shoulders'], 3, '30-45s')`,
    )
    expect(await queryAsSuperuser(db, 'select name from public.exercise_library')).toEqual([{ name: 'Plank' }])
  })

  it('rate limits inserts per user without blocking other users', async () => {
    await signInAs(db, USER_A)
    for (let i = 0; i < 30; i++) {
      await db.query(`insert into public.exercise_library (name) values ($1)`, [`Exercise ${i}`])
    }
    await expectRejected(db.query(`insert into public.exercise_library (name) values ('Too many')`))
    await signInAs(db, USER_B)
    await db.query(`insert into public.exercise_library (name) values ('B can still add')`)
    expect((await queryAsSuperuser(db, 'select 1 from public.exercise_library')).length).toBe(31)
  })
})
