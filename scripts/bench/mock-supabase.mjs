// A small fake Supabase (REST + auth) for the benchmark, so runs are not
// affected by network or real data. Only what the app uses is implemented.
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { applyQuery, matches, parseFilters } from './postgrest.mjs'
import { BENCH_USER_ID, benchSession, benchUser, buildFixtures } from './fixtures.mjs'

const NUMERIC_ID_TABLES = new Set(['exercise_library', 'workout_plans', 'workout_day_completions', 'running_enrollments', 'free_runs'])

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      try { resolve(text ? JSON.parse(text) : null) } catch { resolve(null) }
    })
  })
}

export function startMockSupabase({ port = 54399, latencyMs = 0 } = {}) {
  const url = `http://127.0.0.1:${port}`
  const { tables, lastPerformed } = buildFixtures()
  const exercises = new Map(tables.exercise_library.map(row => [row.id, row]))
  const nextId = new Map([...NUMERIC_ID_TABLES].map(name => [name, Math.max(0, ...(tables[name] ?? []).map(r => Number(r.id) || 0)) + 1]))
  let requests = 0

  const withEmbeds = (table, rows, select) => {
    if (!select) return rows
    if (table === 'workout_plans' && select.includes('exercise_library')) {
      return rows.map(row => ({ ...row, exercise_library: exercises.get(row.exercise_id) ?? null }))
    }
    if (table === 'strength_session_exercises' && select.includes('strength_sets')) {
      return rows.map(row => ({
        ...row,
        strength_sets: tables.strength_sets.filter(set => set.session_exercise_id === row.id),
      }))
    }
    if (table === 'strength_sessions' && select.includes('strength_session_exercises')) {
      return rows.map(row => ({
        ...row,
        strength_session_exercises: tables.strength_session_exercises
          .filter(exercise => exercise.session_id === row.id)
          .map(exercise => ({
            ...exercise,
            strength_sets: tables.strength_sets.filter(set => set.session_exercise_id === exercise.id),
          })),
      }))
    }
    return rows
  }

  const server = http.createServer(async (req, res) => {
    requests += 1
    const cors = {
      'access-control-allow-origin': req.headers.origin ?? '*',
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS',
      'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
      'access-control-expose-headers': 'content-range, x-total-count',
      vary: 'origin',
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return }
    if (latencyMs > 0) await new Promise(resolve => setTimeout(resolve, latencyMs))

    const send = (status, body, extra = {}) => {
      const headers = { ...cors, ...extra }
      if (body === undefined) { res.writeHead(status, headers); res.end(); return }
      res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }

    const u = new URL(req.url, url)
    const path = u.pathname

    // ── Auth ──
    if (path === '/auth/v1/user') return send(200, benchUser())
    if (path === '/auth/v1/token') return send(200, benchSession(url).session)
    if (path === '/auth/v1/logout') return send(204)
    if (path.startsWith('/auth/v1/')) return send(200, {})

    // ── RPC ──
    if (path === '/rest/v1/rpc/get_exercise_last_performed') return send(200, lastPerformed)
    if (path === '/rest/v1/rpc/list_feature_requests') {
      const body = (await readBody(req)) ?? {}
      const limit = Math.min(100, Math.max(1, Number(body.p_limit) || 20))
      let rows = [...(tables.feature_requests ?? [])]
      if (body.p_before_created_at && body.p_before_id) {
        rows = rows.filter(row =>
          row.created_at < body.p_before_created_at
          || (row.created_at === body.p_before_created_at && row.id < body.p_before_id))
      }
      rows = rows
        .sort((a, b) => (a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : (a.created_at < b.created_at ? 1 : -1)))
        .slice(0, limit)
      return send(200, rows.map(row => ({
        id: row.id,
        body: row.body,
        created_at: row.created_at,
        mine: row.created_by === BENCH_USER_ID,
      })))
    }
    if (path === '/rest/v1/rpc/save_strength_session') {
      const body = (await readBody(req)) ?? {}
      const session = body.p_session
      if (!session || typeof session !== 'object' || !session.id) {
        return send(400, { message: 'Invalid strength session.' })
      }
      const now = new Date().toISOString()
      const existing = tables.strength_sessions.find(row => row.id === session.id && row.user_id === BENCH_USER_ID)
      const oldExerciseIds = new Set(
        tables.strength_session_exercises
          .filter(row => row.session_id === session.id && row.user_id === BENCH_USER_ID)
          .map(row => row.id),
      )
      tables.strength_session_exercises = tables.strength_session_exercises
        .filter(row => row.session_id !== session.id || row.user_id !== BENCH_USER_ID)
      tables.strength_sets = tables.strength_sets
        .filter(row => !oldExerciseIds.has(row.session_exercise_id))
      const sessionRow = {
        id: session.id,
        user_id: BENCH_USER_ID,
        client_mutation_id: session.client_mutation_id ?? null,
        name: session.name,
        notes: session.notes ?? null,
        started_at: session.started_at,
        ended_at: session.ended_at,
        duration_s: session.duration_s,
        timezone: session.timezone,
        local_date: session.local_date,
        is_deload: session.is_deload === true,
        source: session.source ?? 'manual',
        source_uid: session.source_uid ?? null,
        client_updated_at: session.client_updated_at,
        created_at: existing?.created_at ?? now,
        updated_at: now,
      }
      if (existing) Object.assign(existing, sessionRow)
      else tables.strength_sessions.push(sessionRow)
      for (const exercise of Array.isArray(session.exercises) ? session.exercises : []) {
        tables.strength_session_exercises.push({
          id: exercise.id,
          user_id: BENCH_USER_ID,
          session_id: session.id,
          exercise_id: exercise.exercise_id,
          exercise_name: exercise.exercise_name,
          position: exercise.position,
          notes: exercise.notes ?? null,
          rest_s: exercise.rest_s ?? null,
          created_at: now,
        })
        for (const set of Array.isArray(exercise.sets) ? exercise.sets : []) {
          tables.strength_sets.push({
            id: set.id,
            user_id: BENCH_USER_ID,
            session_exercise_id: exercise.id,
            position: set.position,
            reps: set.reps ?? null,
            weight_kg: set.weight_kg ?? null,
            set_kind: set.set_kind ?? 'working',
            rpe: set.rpe ?? null,
            rir: set.rir ?? null,
            duration_s: set.duration_s ?? null,
            distance_m: set.distance_m ?? null,
            reps_left: set.reps_left ?? null,
            reps_right: set.reps_right ?? null,
            note: set.note ?? null,
            created_at: now,
          })
        }
      }
      return send(200, { status: 'saved', id: session.id, updated_at: now })
    }
    if (path === '/rest/v1/rpc/delete_strength_session') {
      const body = (await readBody(req)) ?? {}
      const sessionId = body.p_session_id
      const oldExerciseIds = new Set(
        tables.strength_session_exercises
          .filter(row => row.session_id === sessionId && row.user_id === BENCH_USER_ID)
          .map(row => row.id),
      )
      tables.strength_sessions = tables.strength_sessions
        .filter(row => !(row.id === sessionId && row.user_id === BENCH_USER_ID))
      tables.strength_session_exercises = tables.strength_session_exercises
        .filter(row => !(row.session_id === sessionId && row.user_id === BENCH_USER_ID))
      tables.strength_sets = tables.strength_sets
        .filter(row => !oldExerciseIds.has(row.session_exercise_id))
      return send(200, { status: 'deleted' })
    }
    if (path === '/rest/v1/rpc/save_user_mode_state') return send(200, { revision: 1, updated_at: new Date().toISOString() })
    if (path === '/rest/v1/rpc/delete_user_mode_state') return send(200, null)
    if (path.startsWith('/rest/v1/rpc/')) return send(200, [])

    // ── Tables ──
    const match = /^\/rest\/v1\/(\w+)$/.exec(path)
    if (!match) return send(404, { message: 'Not found' })
    const table = match[1]
    if (!tables[table]) tables[table] = []
    const rows = tables[table]
    const accept = String(req.headers.accept ?? '')
    const prefer = String(req.headers.prefer ?? '')
    const wantsObject = accept.includes('vnd.pgrst.object')
    const wantsBody = prefer.includes('return=representation')
    const select = u.searchParams.get('select')

    const reply = (status, list) => {
      const countHeader = prefer.includes('count=') ? { 'content-range': list.length ? `0-${list.length - 1}/${list.length}` : '*/0' } : {}
      if (req.method === 'HEAD') return send(status, undefined, countHeader)
      if (wantsObject) {
        if (list.length !== 1) return send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `${list.length} rows`, hint: null })
        return send(status, list[0], countHeader)
      }
      return send(status, list, countHeader)
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return reply(200, withEmbeds(table, applyQuery(rows, u.searchParams), select))
    }

    if (req.method === 'POST') {
      const body = await readBody(req)
      const input = Array.isArray(body) ? body : body ? [body] : []
      const conflict = (u.searchParams.get('on_conflict') ?? '').split(',').filter(Boolean)
      const ignore = prefer.includes('ignore-duplicates')
      const written = []
      for (const item of input) {
        const existing = conflict.length ? rows.find(row => conflict.every(c => String(row[c]) === String(item[c]))) : null
        if (existing) {
          if (!ignore) { Object.assign(existing, item); written.push(existing) }
          continue
        }
        const row = { ...item }
        if (row.id === undefined) row.id = NUMERIC_ID_TABLES.has(table) ? nextId.get(table) : randomUUID()
        if (NUMERIC_ID_TABLES.has(table)) nextId.set(table, Math.max(nextId.get(table), Number(row.id) + 1))
        if (row.created_at === undefined) row.created_at = new Date().toISOString()
        rows.push(row)
        written.push(row)
      }
      return wantsBody ? reply(201, withEmbeds(table, written, select)) : send(201)
    }

    if (req.method === 'PATCH') {
      const body = (await readBody(req)) ?? {}
      const filters = parseFilters(u.searchParams)
      const changed = rows.filter(row => matches(row, filters))
      for (const row of changed) Object.assign(row, body)
      return wantsBody ? reply(200, withEmbeds(table, changed, select)) : send(204)
    }

    if (req.method === 'DELETE') {
      const filters = parseFilters(u.searchParams)
      const removed = rows.filter(row => matches(row, filters))
      tables[table] = rows.filter(row => !matches(row, filters))
      return wantsBody ? reply(200, removed) : send(204)
    }

    return send(405, { message: 'Method not allowed' })
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({
      url,
      requestCount: () => requests,
      close: () => new Promise(done => server.close(() => done())),
    }))
  })
}
