// Deterministic data for the benchmark: 200 exercises, 4 slots on each day of
// the weeks around today, one signed-in user. Matches PERFORMANCE.md's setup.

export const BENCH_USER_ID = '00000000-0000-4000-8000-00000000be0c'
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const TYPES = ['upper_body', 'lower_body', 'core', 'cardio', 'full_body', 'flexibility']
const AREAS = {
  upper_body: [['chest', 'triceps'], ['back', 'biceps'], ['shoulders', 'triceps'], ['biceps'], ['triceps'], ['lats', 'biceps']],
  lower_body: [['quads', 'glutes'], ['hamstrings', 'glutes'], ['calves'], ['glutes']],
  core: [['core', 'abs'], ['obliques'], ['lower back']],
  cardio: [['cardio']],
  full_body: [['full body'], ['glutes', 'hamstrings', 'core']],
  flexibility: [['hamstrings'], ['hip flexors']],
}
const NAMES = {
  upper_body: 'Press', lower_body: 'Squat', core: 'Plank', cardio: 'Intervals', full_body: 'Complex', flexibility: 'Stretch',
}

function pad(n) { return String(n).padStart(2, '0') }
export function localISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export function mondayOf(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7))
  return copy
}
function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + n))
}

export function buildFixtures(now = new Date()) {
  const today = localISO(now)
  const created = '2026-01-01T00:00:00.000Z'
  const exercises = Array.from({ length: 200 }, (_, i) => {
    const type = TYPES[i % TYPES.length]
    const options = AREAS[type]
    const areas = options[Math.floor(i / TYPES.length) % options.length]
    return {
      id: i + 1,
      name: `${areas[0].replace(/\b\w/g, c => c.toUpperCase())} ${NAMES[type]} ${i + 1}`,
      description: `Benchmark exercise ${i + 1}. Controlled tempo, full range of motion.`,
      exercise_type: type,
      impact_areas: areas,
      default_sets: 3,
      default_reps: type === 'cardio' ? '20 min' : '8-12',
      sort_order: i + 1,
      created_by: i % 10 === 0 ? BENCH_USER_ID : null,
      archived_at: null,
      created_at: created,
    }
  })

  const slots = []
  const lastDone = new Map()
  let id = 1
  const thisMonday = localISO(mondayOf(now))
  for (let w = -2; w <= 2; w++) {
    const weekStart = addDays(thisMonday, w * 7)
    WEEKDAYS.forEach((weekday, d) => {
      const date = addDays(weekStart, d)
      for (let k = 0; k < 4; k++) {
        const exerciseId = (((w + 2) * 7 + d) * 4 + k) % exercises.length + 1
        const done = date < today && k < 3
        const completedAt = done ? `${date}T08:00:00.000Z` : null
        if (completedAt && (!lastDone.has(exerciseId) || lastDone.get(exerciseId) < completedAt)) lastDone.set(exerciseId, completedAt)
        slots.push({
          id: id++, user_id: BENCH_USER_ID, week_start: weekStart, weekday, exercise_id: exerciseId,
          custom_sets: null, custom_reps: null, notes: '', sort_order: k, completed_at: completedAt, created_at: created,
        })
      }
    })
  }

  return {
    tables: {
      exercise_library: exercises,
      workout_plans: slots,
      workout_day_completions: [],
      strength_sessions: [],
      strength_session_exercises: [],
      strength_sets: [],
      exercise_favourites: [1, 7, 13].map(exercise_id => ({ user_id: BENCH_USER_ID, exercise_id, created_at: created })),
      user_profiles: [{ id: BENCH_USER_ID, username: 'bench', preferred_mode: null, week_split: null, created_at: created }],
      marathon_completions: [],
      marathon_run_logs: [],
      running_enrollments: [],
      free_runs: [],
      arcade_xp_events: [],
      saved_week_splits: [],
      feature_requests: Array.from({ length: 25 }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        body: `Feature request ${i + 1}`,
        created_by: BENCH_USER_ID,
        created_at: new Date(Date.UTC(2026, 0, 25 - i, 12, 0, 0)).toISOString(),
      })),
    },
    lastPerformed: [...lastDone].map(([exercise_id, last_performed]) => ({ exercise_id, last_performed })),
  }
}

function base64url(value) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')
}

export function benchUser() {
  return {
    id: BENCH_USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'bench@example.com',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { username: 'bench' },
    created_at: '2026-01-01T00:00:00.000Z',
  }
}

/** A long-lived session in the shape supabase-js stores, and the localStorage key it uses for `supabaseUrl`. */
export function benchSession(supabaseUrl, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + 24 * 3600
  const accessToken = [
    base64url({ alg: 'HS256', typ: 'JWT' }),
    base64url({ sub: BENCH_USER_ID, role: 'authenticated', aud: 'authenticated', exp, iat: exp - 24 * 3600 }),
    'bench-signature',
  ].join('.')
  return {
    storageKey: `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`,
    session: {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: 24 * 3600,
      expires_at: exp,
      refresh_token: 'bench-refresh-token',
      user: benchUser(),
    },
  }
}
