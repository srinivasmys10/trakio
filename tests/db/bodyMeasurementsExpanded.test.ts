import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Expanded body measurements (migration 20261231000010) ───────────────────

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')`,
    [USER_A, USER_B],
  )
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await queryAsSuperuser(db, 'delete from public.body_measurements')
})

describe('expanded body measurements migration', () => {
  it('accepts every expanded metric with its canonical unit, sided values and blood pressure pair', async () => {
    await signInAs(db, USER_A)
    const rows: Array<[string, number, string, number | null, string | null]> = [
      ['bodyweight', 72.5, 'kg', null, null],
      ['neck', 38, 'cm', null, null],
      ['shoulders', 120, 'cm', null, null],
      ['chest', 102, 'cm', null, null],
      ['upper_arm', 36, 'cm', null, 'left'],
      ['forearm', 29, 'cm', null, 'right'],
      ['waist', 82, 'cm', null, null],
      ['hips', 96, 'cm', null, null],
      ['thigh', 58, 'cm', null, 'left'],
      ['calf', 38, 'cm', null, 'right'],
      ['body_fat', 18.3, '%', null, null],
      ['blood_pressure', 120, 'mmHg', 80, null],
      ['resting_pulse', 64, 'bpm', null, null],
    ]
    for (const [metric, value, unit, secondary, side] of rows) {
      await db.query(
        `insert into public.body_measurements (measured_on, metric, value, secondary_value, unit, side)
         values ('2026-12-31', $1, $2, $3, $4, $5)`,
        [metric, value, secondary, unit, side],
      )
    }
    const stored = await db.query<{ metric: string }>(
      'select metric from public.body_measurements order by metric',
    )
    expect(stored.rows.map(row => row.metric)).toEqual([
      'blood_pressure', 'body_fat', 'bodyweight', 'calf', 'chest', 'forearm', 'hips',
      'neck', 'resting_pulse', 'shoulders', 'thigh', 'upper_arm', 'waist',
    ])

    // Optional secondary values on non-BP metrics are allowed in range.
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, secondary_value, unit)
       values ('2026-12-31', 'waist', 82, 100, 'cm')`,
    )
  })

  it('rejects wrong units, out-of-range values, unknown metrics and bad secondary values', async () => {
    await signInAs(db, USER_A)
    const rejected: Array<[string, number, string, number | null]> = [
      ['neck', 38, 'kg', null],
      ['upper_arm', 36, 'cm', 0],
      ['waist', 4, 'cm', null],
      ['waist', 301, 'cm', null],
      ['bodyweight', 19.9, 'kg', null],
      ['body_fat', 0.5, '%', null],
      ['body_fat', 76, '%', null],
      ['resting_pulse', 10, 'bpm', null],
      ['resting_pulse', 300, 'bpm', null],
      ['blood_pressure', 120, 'mmHg', null],
      ['blood_pressure', 120, 'mmHg', 29],
      ['blood_pressure', 120, 'mmHg', 181],
      ['blood_pressure', 59, 'mmHg', 80],
      ['blood_pressure', 261, 'mmHg', 80],
      ['blood_pressure', 120, 'cm', 80],
      ['height', 180, 'cm', null],
      ['waist', 82, 'lb', null],
      ['waist', 82, 'cm', 501],
    ]
    for (const [metric, value, unit, secondary] of rejected) {
      await expectRejected(db.query(
        `insert into public.body_measurements (measured_on, metric, value, secondary_value, unit)
         values ('2026-12-31', $1, $2, $3, $4)`,
        [metric, value, secondary, unit],
      ))
    }

    // Existing constraints remain intact after the widening migration.
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, side)
       values ('2026-12-31', 'upper_arm', 36, 'cm', 'middle')`,
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit, note)
       values ('2026-12-31', 'neck', 38, 'cm', $1)`,
      ['x'.repeat(501)],
    ))
    await expectRejected(db.query(
      `insert into public.body_measurements (measured_on, metric, value, unit)
       values ('1800-01-01', 'neck', 38, 'cm')`,
    ))
    expect((await db.query('select * from public.body_measurements')).rows).toEqual([])
  })

  it('keeps rows private to their owner across the expanded metrics', async () => {
    await signInAs(db, USER_A)
    await db.query(
      `insert into public.body_measurements (measured_on, metric, value, secondary_value, unit)
       values ('2026-12-31', 'blood_pressure', 120, 80, 'mmHg')`,
    )
    await signInAs(db, USER_B)
    expect((await db.query('select * from public.body_measurements')).rows).toEqual([])
    const bUpdate = await db.query(
      `update public.body_measurements set value = 140 returning id`,
    )
    expect(bUpdate.rows).toHaveLength(0)
    const bDelete = await db.query('delete from public.body_measurements returning id')
    expect(bDelete.rows).toHaveLength(0)
    await signInAs(db, USER_A)
    expect((await db.query('select metric from public.body_measurements')).rows)
      .toEqual([{ metric: 'blood_pressure' }])
  })
})
