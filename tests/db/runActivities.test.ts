import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, expectRejected, queryAsSuperuser, signInAs } from './harness'

// ─── Rich run activities (migrations 20261227000000_run_activities.sql, 20261228000000_run_activity_import_dedupe.sql) ─

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'
const RUN_1 = 'aaaaaaaa-0000-4000-8000-000000000001'
const RUN_2 = 'aaaaaaaa-0000-4000-8000-000000000002'

let db: PGlite

function activity(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    title: 'Morning Run',
    notes: 'Easy loop',
    rpe: 4,
    started_at: '2026-12-26T19:30:00Z',
    timezone: 'Australia/Sydney',
    local_date: '2026-12-27',
    elapsed_s: 1900,
    moving_s: 1800,
    moving_time_estimated: false,
    distance_m: 5012,
    elevation_gain_m: 42.5,
    elevation_loss_m: 40.1,
    avg_heart_rate_bpm: null,
    max_heart_rate_bpm: null,
    avg_cadence_spm: null,
    calories_kcal: null,
    source: 'phone',
    source_uid: null,
    recording_platform: 'android',
    has_route: true,
    route_bounds: { minLat: -33.9, minLon: 151.2, maxLat: -33.89, maxLon: 151.21 },
    gps_quality: { medianAccuracyM: 4.2, gapCount: 0 },
    engine_version: 1,
    client_updated_at: '2026-12-26T20:05:00.000Z',
    ...overrides,
  }
}

const SPLITS = [
  { split_index: 1, start_ms: 0, end_ms: 355_000, distance_m: 1000, elapsed_ms: 355_000, moving_ms: 355_000, pace_s_per_km: 355, elevation_delta_m: 3.1, avg_heart_rate_bpm: null, avg_cadence_spm: null, is_partial: false },
  { split_index: 2, start_ms: 355_000, end_ms: 712_000, distance_m: 1000, elapsed_ms: 357_000, moving_ms: 340_000, pace_s_per_km: 340, elevation_delta_m: -1.2, avg_heart_rate_bpm: null, avg_cadence_spm: null, is_partial: false },
  { split_index: 3, start_ms: 712_000, end_ms: 760_000, distance_m: 12, elapsed_ms: 48_000, moving_ms: 40_000, pace_s_per_km: 3333, elevation_delta_m: null, avg_heart_rate_bpm: null, avg_cadence_spm: null, is_partial: true },
]

const STREAM = { encoding: 'gzip-base64-json-v1', data: 'H4sIAAAAAAAAA6tWKkktLlGyUlAqSy0qzszPU7JSMDIwMtJRykvMTVWyUqoFAN7YK8wcAAAA', sample_count: 3, byte_size: 52, sha256: 'a'.repeat(64) }

async function save(p: Record<string, unknown>, splits: unknown = SPLITS, stream: unknown = STREAM, restore = false) {
  const result = await db.query<{ result: { status: string; free_run_id?: number } }>(
    'select public.save_run_activity($1::jsonb, $2::jsonb, $3::jsonb, $4) as result',
    [JSON.stringify(p), JSON.stringify(splits), stream === null ? null : JSON.stringify(stream), restore],
  )
  return result.rows[0].result
}

async function count(table: string, where = 'true'): Promise<number> {
  const rows = await queryAsSuperuser<{ n: number }>(db, `select count(*)::int as n from public.${table} where ${where}`)
  return rows[0].n
}

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'a@example.com', '{}'), ($2, 'b@example.com', '{}')`,
    [USER_A, USER_B],
  )
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await queryAsSuperuser(db, 'delete from public.run_activity_tombstones')
  await queryAsSuperuser(db, 'delete from public.run_activities')
  await queryAsSuperuser(db, 'delete from public.free_runs')
})

describe('save_run_activity', () => {
  it('saves activity, splits, stream and a free_runs mirror atomically', async () => {
    await signInAs(db, USER_A)
    const result = await save(activity(RUN_1))
    expect(result.status).toBe('saved')
    expect(typeof result.free_run_id).toBe('number')

    const rows = await db.query<Record<string, unknown>>('select * from public.run_activities')
    expect(rows.rows).toHaveLength(1)
    expect(rows.rows[0]).toMatchObject({ id: RUN_1, user_id: USER_A, title: 'Morning Run', distance_m: 5012, moving_s: 1800, has_route: true })
    expect((await db.query('select split_index from public.run_activity_splits order by split_index')).rows).toHaveLength(3)
    expect((await db.query('select encoding from public.run_activity_streams')).rows).toEqual([{ encoding: 'gzip-base64-json-v1' }])

    const freeRuns = await db.query<{ id: number; ref: string; run_date: Date | string; distance_m: number; duration_s: number; notes: string }>(
      'select id, ref, run_date, distance_m, duration_s, notes from public.free_runs',
    )
    expect(freeRuns.rows).toHaveLength(1)
    expect(freeRuns.rows[0]).toMatchObject({ id: result.free_run_id, ref: RUN_1, distance_m: 5012, duration_s: 1800, notes: 'Easy loop' })
    // run_date is the activity's local date, not the UTC date of started_at.
    expect(String((await db.query<{ d: string }>('select run_date::text as d from public.free_runs')).rows[0].d)).toBe('2026-12-27')
  })

  it('keeps the first copy when the same file is imported twice under different ids', async () => {
    await signInAs(db, USER_A)
    const uid = 'file:' + 'b'.repeat(64)
    expect((await save(activity(RUN_1, { source: 'file_import', source_uid: uid, recording_platform: null }))).status).toBe('saved')
    const second = await save(activity(RUN_2, { source: 'file_import', source_uid: uid, recording_platform: null }))
    expect(second.status).toBe('duplicate')
    expect(await count('run_activities')).toBe(1)
    expect(await count('free_runs')).toBe(1)
    // Another user importing the same file is unaffected.
    await signInAs(db, USER_B)
    expect((await save(activity(RUN_2, { source: 'file_import', source_uid: uid, recording_platform: null }))).status).toBe('saved')
  })

  it('treats Health Connect sessions like files: one copy per user and record id', async () => {
    await signInAs(db, USER_A)
    const uid = 'hc:0f8fad5b-d9cb-469f-a165-70867728950e'
    expect((await save(activity(RUN_1, { source: 'health_connect', source_uid: uid, recording_platform: null }))).status).toBe('saved')
    expect((await save(activity(RUN_2, { source: 'health_connect', source_uid: uid, recording_platform: null }))).status).toBe('duplicate')
    // The same record id from a file import is a different source and is allowed.
    expect((await save(activity('aaaaaaaa-0000-4000-8000-000000000003', { source: 'file_import', source_uid: uid, recording_platform: null }))).status).toBe('saved')
  })

  it('is idempotent on replay and never changes measured values', async () => {
    await signInAs(db, USER_A)
    const first = await save(activity(RUN_1))
    const replay = await save(activity(RUN_1, { distance_m: 9999, title: 'Older title', client_updated_at: '2026-12-26T19:00:00Z' }))
    expect(replay).toEqual({ status: 'exists', free_run_id: first.free_run_id })
    const row = (await db.query<{ distance_m: number; title: string }>('select distance_m, title from public.run_activities')).rows[0]
    expect(row).toEqual({ distance_m: 5012, title: 'Morning Run' })
    expect(await count('run_activity_splits')).toBe(3)
    expect(await count('free_runs')).toBe(1)

    const newer = await save(activity(RUN_1, { title: 'Renamed', notes: 'New notes', client_updated_at: '2026-12-27T08:00:00Z' }))
    expect(newer.status).toBe('exists')
    expect((await db.query('select title, notes from public.run_activities')).rows).toEqual([{ title: 'Renamed', notes: 'New notes' }])
    expect((await db.query('select notes from public.free_runs')).rows).toEqual([{ notes: 'New notes' }])
  })

  it('saves a run without a route or stream, and uses elapsed time when moving time is zero', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_2, { has_route: false, route_bounds: null, gps_quality: null, moving_s: 0, distance_m: 0, notes: null }), [], null)
    expect(await count('run_activity_streams')).toBe(0)
    expect((await db.query('select duration_s, distance_m from public.free_runs')).rows).toEqual([{ duration_s: 1900, distance_m: 0 }])
  })

  it('saves walks, mirrors their type and keeps it immutable', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1, { activity_type: 'walk', title: '' }))
    expect((await db.query('select activity_type, title from public.run_activities')).rows)
      .toEqual([{ activity_type: 'walk', title: 'Walk' }])
    expect((await db.query('select activity_type from public.free_runs')).rows)
      .toEqual([{ activity_type: 'walk' }])

    // Invalid types are rejected before anything is stored.
    await expectRejected(save(activity(RUN_2, { activity_type: 'swim' })))
    expect(await count('run_activities')).toBe(1)

    // Neither the activity nor its linked free-run mirror can change type.
    await expectRejected(db.query("update public.run_activities set activity_type = 'run' where id = $1", [RUN_1]))
    await db.query("update public.free_runs set activity_type = 'run' where ref = $1", [RUN_1])
    expect((await db.query('select activity_type from public.free_runs')).rows)
      .toEqual([{ activity_type: 'walk' }])

    // Replay/restore keeps the saved type.
    await save(activity(RUN_1, { activity_type: 'run', title: 'Renamed walk', client_updated_at: '2026-12-27T08:00:00Z' }))
    expect((await db.query('select activity_type from public.run_activities')).rows)
      .toEqual([{ activity_type: 'walk' }])
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    await save(activity(RUN_1, { activity_type: 'walk' }), SPLITS, STREAM, true)
    expect((await db.query('select activity_type from public.free_runs')).rows)
      .toEqual([{ activity_type: 'walk' }])
  })

  it('rolls back everything when any part is invalid', async () => {
    await signInAs(db, USER_A)
    await expectRejected(save(activity(RUN_1), [{ ...SPLITS[0], moving_ms: 999_999_999 }]))
    await expectRejected(save(activity(RUN_1), SPLITS, { ...STREAM, encoding: 'zip' }))
    await expectRejected(save(activity(RUN_1, { distance_m: 250_000 })))
    await expectRejected(save(activity(RUN_1, { moving_s: 2000, elapsed_s: 1900 })))
    await expectRejected(save(activity(RUN_1, { notes: 'x'.repeat(501) })))
    await expectRejected(save(activity(RUN_1, { rpe: 11 })))
    await expectRejected(save(activity(RUN_1, { source: 'strava' })))
    await expectRejected(save(activity(RUN_1, { user_id: USER_B })))
    await expectRejected(save(activity(RUN_1), { not: 'an array' }))
    expect(await count('run_activities')).toBe(0)
    expect(await count('run_activity_splits')).toBe(0)
    expect(await count('free_runs')).toBe(0)
  })

  it('refuses to resurrect a deleted run unless restoring', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    expect(await save(activity(RUN_1))).toEqual({ status: 'deleted' })
    expect(await count('run_activities')).toBe(0)
    expect(await count('free_runs')).toBe(0)

    const restored = await save(activity(RUN_1), SPLITS, STREAM, true)
    expect(restored.status).toBe('saved')
    expect(await count('run_activities')).toBe(1)
    expect(await count('free_runs')).toBe(1)
    expect(await count('run_activity_tombstones')).toBe(0)
  })

  it('dedupes imports by source uid', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1, { source: 'health_connect', source_uid: 'hc-123', recording_platform: null }))
    const duplicate = await save(activity(RUN_2, { source: 'health_connect', source_uid: 'hc-123', recording_platform: null }))
    expect(duplicate).toEqual({ status: 'duplicate' })
    await save(activity(RUN_2, { source: 'file_import', source_uid: 'hc-123', recording_platform: null }))
    expect(await count('run_activities')).toBe(2)
  })

  it('requires a signed-in user', async () => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role authenticated')
    await expectRejected(save(activity(RUN_1)))
  })
})

describe('update_run_activity_details', () => {
  it('applies newer edits, ignores stale ones, mirrors notes and reports deleted runs', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    const update = async (title: string, notes: string | null, rpe: number | null, at: string) => (await db.query<{ r: { status: string } }>(
      'select public.update_run_activity_details($1, $2, $3, $4::smallint, $5::timestamptz) as r', [RUN_1, title, notes, rpe, at],
    )).rows[0].r.status

    expect(await update('Tempo', 'Felt strong', 7, '2026-12-27T09:00:00Z')).toBe('updated')
    expect(await update('Old edit', 'stale', 2, '2026-12-27T08:00:00Z')).toBe('stale')
    expect((await db.query('select title, notes, rpe from public.run_activities')).rows).toEqual([{ title: 'Tempo', notes: 'Felt strong', rpe: 7 }])
    expect((await db.query('select notes from public.free_runs')).rows).toEqual([{ notes: 'Felt strong' }])

    await db.query('select public.delete_run_activity($1)', [RUN_1])
    expect(await update('After delete', null, null, '2026-12-28T00:00:00Z')).toBe('deleted')
  })

  it('rejects edits more than five minutes in the future', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await expectRejected(db.query(
      `select public.update_run_activity_details($1, 'Future', null, null, now() + interval '10 minutes')`,
      [RUN_1],
    ))
    const future = new Date(Date.now() + 10 * 60_000).toISOString()
    await expectRejected(save(activity(RUN_2, { client_updated_at: future })))
    expect(await count('run_activities')).toBe(1)
  })

  it('cannot change measured values directly', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await expectRejected(db.query('update public.run_activities set distance_m = 1 where id = $1', [RUN_1]))
    await expectRejected(db.query('update public.run_activities set started_at = now() where id = $1', [RUN_1]))
    await db.query("update public.run_activities set title = 'Direct rename' where id = $1", [RUN_1])
    expect((await db.query('select title from public.run_activities')).rows).toEqual([{ title: 'Direct rename' }])
    // Direct notes edits still keep the run-list mirror in step.
    await db.query("update public.run_activities set notes = 'Direct notes' where id = $1", [RUN_1])
    expect((await db.query('select notes from public.free_runs')).rows).toEqual([{ notes: 'Direct notes' }])
  })

  it('keeps splits, streams and tombstones RPC-only', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await expectRejected(db.query(
      'insert into public.run_activity_splits (activity_id, split_index, start_ms, end_ms, distance_m, elapsed_ms, moving_ms) values ($1, 9, 0, 1, 1, 1, 1)',
      [RUN_1],
    ))
    await expectRejected(db.query('delete from public.run_activity_splits'))
    await expectRejected(db.query('delete from public.run_activity_streams'))
    await expectRejected(db.query(
      "insert into public.run_activity_streams (activity_id, encoding, data, sample_count, byte_size) values ($1, 'base64-json-v1', 'e30=', 0, 2)",
      [RUN_1],
    ))
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    await expectRejected(db.query('delete from public.run_activity_tombstones'))
    expect(await count('run_activity_tombstones')).toBe(1)
  })
})

describe('delete_run_activity', () => {
  it('removes activity, splits, stream and mirror, and records a tombstone', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    expect(await count('run_activities')).toBe(0)
    expect(await count('run_activity_splits')).toBe(0)
    expect(await count('run_activity_streams')).toBe(0)
    expect(await count('free_runs')).toBe(0)
    expect((await db.query('select activity_id from public.run_activity_tombstones')).rows).toEqual([{ activity_id: RUN_1 }])
    // Deleting twice (offline replay) is harmless.
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    expect(await count('run_activity_tombstones')).toBe(1)
  })
})

describe('existing free-run UI on a mirrored row', () => {
  it('only changes notes when the linked free run is edited, and syncs them to the activity', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await db.query(`update public.free_runs set distance_m = 1, duration_s = 2, run_date = '2020-01-01', notes = 'Edited in list' where ref = $1`, [RUN_1])
    expect((await db.query('select distance_m, duration_s, run_date::text as d, notes from public.free_runs')).rows)
      .toEqual([{ distance_m: 5012, duration_s: 1800, d: '2026-12-27', notes: 'Edited in list' }])
    expect((await db.query('select notes from public.run_activities')).rows).toEqual([{ notes: 'Edited in list' }])
  })

  it('deletes the activity and tombstones it when the linked free run is deleted', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await db.query('delete from public.free_runs where ref = $1', [RUN_1])
    expect(await count('run_activities')).toBe(0)
    expect(await count('run_activity_tombstones')).toBe(1)
    // Undo in the list re-adds a plain summary with the same ref; that is allowed.
    await db.query(`insert into public.free_runs (ref, run_date, distance_m, duration_s) values ($1, '2026-12-27', 5012, 1800)`, [RUN_1])
    expect(await count('free_runs')).toBe(1)
  })

  it('leaves ordinary manual runs untouched', async () => {
    await signInAs(db, USER_A)
    await db.query(`insert into public.free_runs (run_date, distance_m, duration_s) values ('2026-12-20', 3000, 1000)`)
    await db.query(`update public.free_runs set distance_m = 3100`)
    expect((await db.query('select distance_m from public.free_runs')).rows).toEqual([{ distance_m: 3100 }])
    await db.query('delete from public.free_runs')
    expect(await count('run_activity_tombstones')).toBe(0)
  })
})

describe('row-level security', () => {
  it('keeps every table private to its owner', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))

    await signInAs(db, USER_B)
    for (const table of ['run_activities', 'run_activity_splits', 'run_activity_streams', 'run_activity_tombstones']) {
      expect((await db.query(`select * from public.${table}`)).rows).toEqual([])
    }
    // B saving with A's id cannot read or overwrite A's row (primary key conflict, rejected).
    await expectRejected(save(activity(RUN_1, { title: 'B copy' })))
    // B cannot edit, delete or attach rows to A's run.
    await db.query("update public.run_activities set title = 'hijack'")
    await db.query('delete from public.run_activities')
    await db.query('select public.delete_run_activity($1)', [RUN_1])
    await expectRejected(db.query(
      'insert into public.run_activity_splits (activity_id, split_index, start_ms, end_ms, distance_m, elapsed_ms, moving_ms) values ($1, 9, 0, 1, 1, 1, 1)',
      [RUN_1],
    ))
    await expectRejected(db.query(
      "insert into public.run_activity_streams (activity_id, encoding, data, sample_count, byte_size) values ($1, 'base64-json-v1', 'e30=', 0, 2)",
      [RUN_1],
    ))
    const details = (await db.query<{ r: { status: string } }>(
      "select public.update_run_activity_details($1, 'hijack', null, null, now() + interval '1 day') as r", [RUN_1],
    )).rows[0].r.status
    // B's delete call above only tombstoned the id for B, so B now sees it as deleted.
    expect(details).toBe('deleted')

    const rows = await queryAsSuperuser<{ title: string; user_id: string }>(db, 'select title, user_id from public.run_activities')
    expect(rows).toEqual([{ title: 'Morning Run', user_id: USER_A }])
    expect(await count('free_runs', `user_id = '${USER_A}'`)).toBe(1)
    expect(await count('run_activity_splits')).toBe(3)
  })
})

describe('account deletion', () => {
  it('cascades every run table without tombstoning', async () => {
    await signInAs(db, USER_A)
    await save(activity(RUN_1))
    await queryAsSuperuser(db, "select set_config('request.jwt.claim.sub', '', false)")
    const temp = '33333333-3333-4333-8333-333333333333'
    await queryAsSuperuser(db, `insert into auth.users (id, email) values ($1, 'c@example.com')`, [temp])
    await signInAs(db, temp)
    await save(activity(RUN_2))
    await queryAsSuperuser(db, "select set_config('request.jwt.claim.sub', '', false)")
    await queryAsSuperuser(db, 'delete from auth.users where id = $1', [temp])
    expect(await count('run_activities', `user_id = '${temp}'`)).toBe(0)
    expect(await count('free_runs', `user_id = '${temp}'`)).toBe(0)
    expect(await count('run_activity_tombstones', `user_id = '${temp}'`)).toBe(0)
    expect(await count('run_activities', `user_id = '${USER_A}'`)).toBe(1)
  })
})
