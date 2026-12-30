import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Strength progression rules (migration 20261231000009) ───────────────────

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

let db: PGlite
let exerciseA: number

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')`,
    [USER_A, USER_B],
  )
  await signInAs(db, USER_A)
  const row = await db.query<{ id: number }>(
    `insert into public.exercise_library (name) values ('Rule Squat') returning id::bigint as id`,
  )
  exerciseA = Number(row.rows[0]!.id)
})

afterAll(async () => {
  await db?.close()
})

describe('strength progression rules migration', () => {
  it('supports owner-only CRUD with one rule per user and exercise', async () => {
    await signInAs(db, USER_A)
    const inserted = await db.query<{ id: string; kind: string; config: Record<string, unknown> }>(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'double', '{"increment_kg":2.5,"min_reps":8,"max_reps":12,"target_sets":3,"target_reps":8,"deload_percent":10,"rationale":"Base"}'::jsonb)
       returning id, kind, config`,
      [exerciseA],
    )
    expect(inserted.rows).toHaveLength(1)
    expect(inserted.rows[0]!.kind).toBe('double')
    expect(inserted.rows[0]!.config).toMatchObject({ increment_kg: 2.5, min_reps: 8, max_reps: 12 })
    const ruleId = inserted.rows[0]!.id

    // One rule per user/exercise.
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'linear', '{}'::jsonb)`,
      [exerciseA],
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (user_id, exercise_id, kind, config)
       values ($1, $2, 'linear', '{}'::jsonb)`,
      [USER_B, exerciseA],
    ))

    // Owner can update their rule in place.
    const updated = await db.query<{ kind: string; config: Record<string, unknown> }>(
      `update public.strength_progression_rules
          set kind = 'linear', config = '{"increment_kg":5,"target_reps":5,"target_sets":5}'::jsonb
        where id = $1
        returning kind, config`,
      [ruleId],
    )
    expect(updated.rows).toEqual([{
      kind: 'linear',
      config: { increment_kg: 5, target_reps: 5, target_sets: 5 },
    }])

    // Another user sees nothing and cannot update/delete A's rule, but can create their own.
    await signInAs(db, USER_B)
    expect((await db.query('select id from public.strength_progression_rules')).rows).toEqual([])
    const bUpdate = await db.query(
      `update public.strength_progression_rules set kind = 'amrap' where id = $1 returning id`,
      [ruleId],
    )
    expect(bUpdate.rows).toHaveLength(0)
    const bDelete = await db.query(
      `delete from public.strength_progression_rules where id = $1 returning id`,
      [ruleId],
    )
    expect(bDelete.rows).toHaveLength(0)
    await db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'amrap', '{}'::jsonb)`,
      [exerciseA],
    )
    expect((await db.query('select exercise_id::bigint as exercise_id from public.strength_progression_rules')).rows)
      .toEqual([{ exercise_id: exerciseA }])

    // A still has their rule unchanged and can delete it.
    await signInAs(db, USER_A)
    expect((await db.query<{ kind: string }>('select kind from public.strength_progression_rules')).rows)
      .toEqual([{ kind: 'linear' }])
    const deleted = await db.query(
      'delete from public.strength_progression_rules where id = $1 returning id',
      [ruleId],
    )
    expect(deleted.rows).toHaveLength(1)
    expect(await queryAsSuperuser(db, 'select id from public.strength_progression_rules')).toEqual([
      expect.objectContaining({ id: expect.any(String) }),
    ])
    await queryAsSuperuser(db, 'delete from public.strength_progression_rules')
  })

  it('rejects invalid kinds, config shapes, unknown keys, oversized configs and missing exercises', async () => {
    await signInAs(db, USER_A)
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'wave', '{}'::jsonb)`,
      [exerciseA],
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'double', '[]'::jsonb)`,
      [exerciseA],
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'double', '{"unknown_key":1}'::jsonb)`,
      [exerciseA],
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values ($1, 'double', $2::jsonb)`,
      [exerciseA, JSON.stringify({ rationale: 'x'.repeat(2500) })],
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, kind, config)
       values (99999999, 'double', '{}'::jsonb)`,
    ))
    await expectRejected(db.query(
      `insert into public.strength_progression_rules (exercise_id, config)
       values ($1, '{}'::jsonb)`,
      [exerciseA],
    ))

    // The table stays empty after rejected inserts.
    expect((await db.query('select * from public.strength_progression_rules')).rows).toEqual([])
  })

  it('enables owner-only RLS and the expected index', async () => {
    const rls = await queryAsSuperuser<{ relrowsecurity: boolean }>(
      db,
      `select relrowsecurity from pg_class where oid = 'public.strength_progression_rules'::regclass`,
    )
    expect(rls[0]!.relrowsecurity).toBe(true)
    const policies = await queryAsSuperuser<{ cmd: string }>(
      db,
      `select cmd from pg_policies
        where schemaname = 'public' and tablename = 'strength_progression_rules'
        order by cmd`,
    )
    expect(policies.map(row => row.cmd)).toEqual(['DELETE', 'INSERT', 'SELECT', 'UPDATE'])
    const indexes = await queryAsSuperuser<{ indexname: string }>(
      db,
      `select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'strength_progression_rules'`,
    )
    expect(indexes.map(row => row.indexname)).toContain('strength_progression_rules_user_idx')
  })
})
