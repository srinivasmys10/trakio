import { test, expect, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const URL = process.env.SUPABASE_TEST_URL!
const ANON_KEY = process.env.SUPABASE_TEST_ANON_KEY!
const SERVICE_KEY = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY!

const run = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
const uuid = () => crypto.randomUUID()

const createdUserIds: string[] = []
const createdExerciseIds: number[] = []
let admin: SupabaseClient

test.beforeAll(() => {
  admin = createClient(URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
})

test.afterAll(async () => {
  if (!admin) return
  if (createdExerciseIds.length > 0) {
    await admin.from('exercise_library').delete().in('id', createdExerciseIds)
  }
  for (const id of createdUserIds) {
    await admin.auth.admin.deleteUser(id)
  }
})

async function createUser(username: string, password = `pw-${run}`) {
  const email = `${username}.${run}@example.test`
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username },
  })
  if (error || !data.user) throw error ?? new Error('Could not create user')
  createdUserIds.push(data.user.id)
  return { id: data.user.id, email, password, username }
}

async function signedInClient(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return client
}

async function uiSignIn(page: Page, email: string, password: string) {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Sign In' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()
}

test('UI signup maps duplicate username, persists session, signs out and back in', async ({ page }) => {
  const existing = await createUser(`taken_${run}`.slice(0, 30).toLowerCase())
  const newEmail = `signup.${run}@example.test`
  const newUsername = `fresh_${run}`.slice(0, 30).toLowerCase()

  await page.goto('/')
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()
  await page.getByRole('tab', { name: 'Create Account' }).click()
  await page.getByLabel('Username (optional)').fill(existing.username.toUpperCase())
  await page.getByLabel('Email').fill(newEmail)
  await page.getByLabel('Password').fill(`pw-${run}`)
  await page.locator('form').getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByRole('alert')).toContainText('That username is already taken.')

  await page.getByLabel('Username (optional)').fill(newUsername)
  await page.locator('form').getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()

  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  const created = users.users.find(user => user.email === newEmail)
  expect(created).toBeTruthy()
  createdUserIds.push(created!.id)

  await page.reload()
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()

  await page.getByRole('button', { name: 'User menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()
  await uiSignIn(page, newEmail, `pw-${run}`)
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()
})

test('offline mutation queues and replays, and feature requests reach the backend', async ({ page, context }) => {
  const user = await createUser(`offline_${run}`.slice(0, 30).toLowerCase())
  await uiSignIn(page, user.email, user.password)
  const api = await signedInClient(user.email, user.password)

  await page.goto('/places')
  await expect(page.getByRole('heading', { name: /Gym places|Places/i }).first()).toBeVisible()
  await context.setOffline(true)
  const placeName = `Offline gym ${run}`
  await page.getByLabel('Name').fill(placeName)
  await page.getByRole('button', { name: 'Save place' }).click()
  await expect(page.getByText(placeName)).toBeVisible()
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => {
    const { data } = await api.from('gym_places').select('name').eq('name', placeName)
    return data?.length ?? 0
  }, { timeout: 20_000 }).toBe(1)

  const body = `Real E2E feature request ${run}`
  await page.goto('/features')
  await page.getByRole('button', { name: /Request a feature|Suggest/i }).first().click()
  const requestDialog = page.locator('dialog[open]')
  await expect(requestDialog.getByRole('heading', { name: 'Request a feature' })).toBeVisible()
  await requestDialog.getByLabel('Your request').fill(body)
  await requestDialog.getByRole('button', { name: 'Submit request' }).click()
  await expect.poll(async () => {
    const { data } = await api.from('feature_requests').select('body').eq('body', body)
    return data?.length ?? 0
  }, { timeout: 20_000 }).toBe(1)
})

test('replace restore clears prior data, restores strength/mode/plan/gym, and wipes offline state', async ({ page }) => {
  const user = await createUser(`restore_${run}`.slice(0, 30).toLowerCase())
  const api = await signedInClient(user.email, user.password)
  await uiSignIn(page, user.email, user.password)

  const existingExercise = await admin
    .from('exercise_library')
    .insert({ name: `E2E Old Exercise ${run}`, created_by: user.id })
    .select('id')
    .single()
  expect(existingExercise.error).toBeNull()
  const oldExerciseId = Number(existingExercise.data!.id)
  createdExerciseIds.push(oldExerciseId)

  const oldPlace = await api.from('gym_places').insert({
    name: `Old gym ${run}`, equipment: ['barbell'], plates: [20], bar_kg: 20, dumbbells_kg: [10],
  }).select('id').single()
  expect(oldPlace.error).toBeNull()
  expect((await api.rpc('save_user_mode_state', { p_mode_id: 'paper', p_payload: { notes: 'old' }, p_expected_revision: null })).error).toBeNull()
  const oldSessionId = uuid()
  const oldPayload = {
    id: oldSessionId,
    client_mutation_id: `old-${run}`,
    name: 'Old session',
    notes: null,
    started_at: '2026-12-31T07:00:00.000Z',
    ended_at: '2026-12-31T07:30:00.000Z',
    duration_s: 1800,
    timezone: 'UTC',
    local_date: '2026-12-31',
    is_deload: false,
    source: 'manual',
    source_uid: null,
    client_updated_at: '2026-12-31T07:31:00.000Z',
    exercises: [{
      id: uuid(), exercise_id: oldExerciseId, exercise_name: 'E2E Old Exercise', position: 0,
      notes: null, rest_s: 90,
      sets: [{
        id: uuid(), position: 0, reps: 8, weight_kg: 60, set_kind: 'working', rpe: 8, rir: null,
        duration_s: null, distance_m: null, reps_left: null, reps_right: null, note: null,
      }],
    }],
  }
  expect((await api.rpc('save_strength_session', { p_session: oldPayload })).error).toBeNull()

  const backupExerciseId = 424242
  const restoreExerciseName = `Restored Exercise ${run}`
  const restoreSessionId = uuid()
  const restoreMeasurementId = uuid()
  const restorePlaceId = uuid()
  const backup = {
    schemaVersion: 1,
    exportedAt: '2026-12-31T09:30:00Z',
    appVersion: '1.5.0',
    data: {
      profile: null,
      workoutPlans: [{
        id: 1, weekStart: '2026-12-28', weekday: 'Monday', exerciseId: backupExerciseId,
        customSets: 3, customReps: '8', notes: 'restored plan', sortOrder: 1,
        completedAt: null, createdAt: '2026-12-27T00:00:00Z',
      }],
      dayCompletions: [],
      exerciseLibraryOwned: [{
        id: backupExerciseId, slug: null, name: restoreExerciseName, description: '',
        exerciseType: 'upper_body', impactAreas: ['chest'], primaryMuscles: ['chest'],
        secondaryMuscles: [], equipment: ['barbell'], difficulty: 'beginner',
        instructions: [], aliases: [], defaultSets: 3, defaultReps: '8-12',
        sortOrder: 5, isStarter: false, archivedAt: null, createdAt: '2026-12-20T00:00:00Z',
      }],
      savedWeekSplits: [],
      modeState: { paper: { notes: 'restored' } },
      bodyMeasurements: [{
        id: restoreMeasurementId, measuredOn: '2026-12-31', metric: 'bodyweight',
        value: 73, secondaryValue: null, unit: 'kg', side: null, note: null,
        createdAt: '2026-12-31T07:00:00Z',
      }],
      strengthSessions: [{
        id: restoreSessionId, name: 'Restored session', notes: null,
        startedAt: '2026-12-31T08:00:00.000Z', endedAt: '2026-12-31T08:30:00.000Z',
        durationSec: 1800, timezone: 'UTC', localDate: '2026-12-31', isDeload: false,
        source: 'manual', sourceUid: null, clientUpdatedAt: '2026-12-31T08:31:00.000Z',
        exercises: [{
          id: uuid(), exerciseId: backupExerciseId, exerciseName: restoreExerciseName,
          position: 0, notes: null, restSec: 90,
          sets: [{
            id: uuid(), position: 0, reps: 5, weightKg: 70, setKind: 'working', rpe: 8,
            rir: null, durationSec: null, distanceM: null, repsLeft: null, repsRight: null, note: null,
          }],
        }],
      }],
      gymPlaces: [{
        id: restorePlaceId, name: 'Restored gym', equipment: ['barbell'],
        plates: [20, 10], barKg: 20, dumbbellsKg: [10],
        createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      }],
    },
  }

  // Seed pre-restore offline records for this user; replace restore must wipe them.
  await page.evaluate(({ userId }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('trakio-offline', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('records', 'readwrite')
      const store = tx.objectStore('records')
      store.put({ key: `mutations:${userId}::stale`, value: { id: 'stale', type: 'gymPlaceSave', schemaVersion: 1, payload: {} } })
      store.put({ key: `drafts:${userId}::stale`, value: { id: 'stale' } })
      store.put({ key: `tempIds:${userId}::slot:999`, value: 999 })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  }), { userId: user.id })

  await page.goto('/settings/data')
  await expect(page.getByRole('heading', { name: 'Restore from backup' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'trakio-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByRole('heading', { name: 'Preview' })).toBeVisible()
  await page.getByLabel(/I understand replacing/).check()
  await page.getByRole('button', { name: /Replace existing data/ }).click()
  await expect(page.getByRole('heading', { name: 'Restore report' })).toBeVisible()
  await expect(page.getByText(/Restored 1 workouts, 1 measurements, 1 gym places/)).toBeVisible()
  await expect(page.getByText(/failed/i)).toHaveCount(0)

  expect((await api.from('gym_places').select('name')).data).toEqual([{ name: 'Restored gym' }])
  expect((await api.from('body_measurements').select('id')).data).toEqual([{ id: restoreMeasurementId }])
  expect((await api.from('user_mode_state').select('mode_id, payload')).data)
    .toEqual([{ mode_id: 'paper', payload: { notes: 'restored' } }])
  const oldSession = await api.from('strength_sessions').select('id').eq('id', oldSessionId)
  expect(oldSession.data ?? []).toHaveLength(0)
  const session = await api.from('strength_sessions').select('id').eq('id', restoreSessionId)
  expect(session.data).toEqual([{ id: restoreSessionId }])
  const tombstone = await api.from('strength_session_tombstones').select('session_id').eq('session_id', restoreSessionId)
  expect(tombstone.data ?? []).toHaveLength(0)
  const restoredExercise = await api.from('exercise_library').select('id').eq('name', restoreExerciseName).single()
  expect(restoredExercise.error).toBeNull()
  const plan = await api.from('workout_plans').select('exercise_id, notes').eq('notes', 'restored plan').single()
  expect(plan.error).toBeNull()
  expect(plan.data?.exercise_id).toBe(restoredExercise.data!.id)
  expect(plan.data?.exercise_id).not.toBe(oldExerciseId)

  const remaining = await page.evaluate(({ userId }) => new Promise<string[]>((resolve, reject) => {
    const request = indexedDB.open('trakio-offline', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('records', 'readonly')
      const keysRequest = tx.objectStore('records').getAllKeys()
      keysRequest.onsuccess = () => resolve(
        (keysRequest.result as string[]).filter(key => key.includes(`:${userId}::`)),
      )
      keysRequest.onerror = () => reject(keysRequest.error)
    }
  }), { userId: user.id })
  expect(remaining).toEqual([])

  // Account deletion through the real UI removes the Auth user and returns to auth gate.
  await page.getByRole('button', { name: /Settings/i }).click()
  await page.getByRole('button', { name: 'Delete account' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete account?' })
  await dialog.getByLabel(/Type DELETE to confirm/i).fill('DELETE')
  await dialog.getByRole('button', { name: 'Delete account permanently' }).click()
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()
  const deleted = await admin.auth.admin.getUserById(user.id)
  expect(deleted.data.user).toBeNull()
})
