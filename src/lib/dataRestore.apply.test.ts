import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../types/json'
import type { RestorePreview } from './dataRestore'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getAuthUserId: vi.fn(),
  clearUserReadCache: vi.fn(),
  clearOfflineUserData: vi.fn(),
  setActiveOfflineUser: vi.fn(),
  restoreStrengthSessionFromBackup: vi.fn(),
  loadExerciseLibrary: vi.fn(),
  addExercise: vi.fn(),
  loadWeekWorkout: vi.fn(),
  addWorkoutSlot: vi.fn(),
  setDayCompletion: vi.fn(),
  setWorkoutSlotsCompleted: vi.fn(),
  loadSavedSplits: vi.fn(),
  createSavedSplit: vi.fn(),
  saveBodyMeasurement: vi.fn(),
  loadStrengthSessions: vi.fn(),
  saveAccountSplit: vi.fn(),
  loadModeState: vi.fn(),
  saveModeState: vi.fn(),
  savePreferredMode: vi.fn(),
  loadGymPlaces: vi.fn(),
  saveGymPlaceFromReplay: vi.fn(),
}))

vi.mock('./supabase', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('./auth', () => ({ getAuthUserId: mocks.getAuthUserId }))
vi.mock('./db', () => ({
  runDb: async (operation: () => Promise<{ data: unknown; error: unknown }>, options: { fallback: string }) => {
    const result = await operation()
    if (result.error) throw result.error instanceof Error ? result.error : new Error(options.fallback)
    return result.data
  },
}))
vi.mock('./offline/readCache', () => ({ clearUserReadCache: mocks.clearUserReadCache }))
vi.mock('./offline/sync', () => ({
  clearOfflineUserData: mocks.clearOfflineUserData,
  setActiveOfflineUser: mocks.setActiveOfflineUser,
}))
vi.mock('./offline/strengthReplay', () => ({
  restoreStrengthSessionFromBackup: mocks.restoreStrengthSessionFromBackup,
}))
vi.mock('./exerciseLibrary', () => ({
  loadExerciseLibrary: mocks.loadExerciseLibrary,
  addExercise: mocks.addExercise,
}))
vi.mock('./workoutPlan', () => ({
  loadWeekWorkout: mocks.loadWeekWorkout,
  addWorkoutSlot: mocks.addWorkoutSlot,
  setDayCompletion: mocks.setDayCompletion,
  setWorkoutSlotsCompleted: mocks.setWorkoutSlotsCompleted,
}))
vi.mock('./savedSplits', () => ({
  loadSavedSplits: mocks.loadSavedSplits,
  createSavedSplit: mocks.createSavedSplit,
}))
vi.mock('./bodyMeasurements', () => ({ saveBodyMeasurement: mocks.saveBodyMeasurement }))
vi.mock('./strengthSessions', () => ({ loadStrengthSessions: mocks.loadStrengthSessions }))
vi.mock('./weekSplitSync', () => ({ saveAccountSplit: mocks.saveAccountSplit }))
vi.mock('./modeState', () => ({
  loadModeState: mocks.loadModeState,
  saveModeState: mocks.saveModeState,
}))
vi.mock('./profileMode', () => ({ savePreferredMode: mocks.savePreferredMode }))
vi.mock('./gymPlaceRead', () => ({ loadGymPlaces: mocks.loadGymPlaces }))
vi.mock('./gymPlaces', () => ({ saveGymPlaceFromReplay: mocks.saveGymPlaceFromReplay }))

import { applyDataRestore } from './dataRestore'

const USER_ID = 'user-1'

function basePreview(overrides: Partial<RestorePreview> = {}): RestorePreview {
  return {
    schemaVersion: 1,
    exportedAt: '2026-12-31T09:30:00Z',
    appVersion: '1.5.0',
    profile: null,
    workoutPlans: [],
    dayCompletions: [],
    exercises: [],
    savedSplits: [],
    modeState: {},
    bodyMeasurements: [],
    strengthSessions: [],
    gymPlaces: [],
    counts: {
      workoutPlans: 0,
      dayCompletions: 0,
      exercises: 0,
      savedSplits: 0,
      modeState: 0,
      bodyMeasurements: 0,
      strengthSessions: 0,
      gymPlaces: 0,
    },
    warnings: [],
    ...overrides,
  }
}

function exercise(id: number, name = 'Incline Press') {
  return {
    oldId: id,
    slug: 'incline-press',
    name,
    description: '',
    exerciseType: 'upper_body',
    impactAreas: ['chest'],
    primaryMuscles: ['chest'],
    secondaryMuscles: [],
    equipment: ['barbell'],
    difficulty: 'beginner',
    instructions: [],
    aliases: [],
    defaultSets: 3,
    defaultReps: '8-12',
    sortOrder: 1,
    archivedAt: null,
  }
}

function strengthSession(sessionId: string, exerciseId: number, sourceUid: string | null = null) {
  return {
    id: sessionId,
    name: 'Upper A',
    notes: null,
    startedAt: '2026-12-31T07:00:00.000Z',
    endedAt: '2026-12-31T07:45:00.000Z',
    durationSec: 2700,
    timezone: 'UTC',
    localDate: '2026-12-31',
    isDeload: false,
    source: 'manual' as const,
    sourceUid,
    clientUpdatedAt: '2026-12-31T07:46:00.000Z',
    exercises: [{
      id: '10000000-0000-4000-8000-000000000602',
      exerciseId,
      exerciseName: 'Bench Press',
      position: 0,
      notes: null,
      restSec: 120,
      sets: [{
        id: '10000000-0000-4000-8000-000000000603',
        position: 0,
        reps: 8,
        weightKg: 60,
        setKind: 'working' as const,
        rpe: 8,
        rir: null,
        durationSec: null,
        distanceM: null,
        repsLeft: null,
        repsRight: null,
        note: null,
      }],
    }],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getAuthUserId.mockResolvedValue(USER_ID)
  mocks.clearOfflineUserData.mockResolvedValue(undefined)
  mocks.clearUserReadCache.mockResolvedValue(undefined)
  mocks.rpc.mockResolvedValue({ data: { cleared: true }, error: null })
  mocks.loadExerciseLibrary.mockResolvedValue([])
  mocks.addExercise.mockImplementation(async (input: { name: string }) => ({
    id: 55, name: input.name, slug: 'incline-press',
  }))
  mocks.loadWeekWorkout.mockResolvedValue([])
  mocks.addWorkoutSlot.mockResolvedValue({ id: 99, completed: false })
  mocks.setDayCompletion.mockResolvedValue(undefined)
  mocks.setWorkoutSlotsCompleted.mockResolvedValue(undefined)
  mocks.loadSavedSplits.mockResolvedValue([])
  mocks.createSavedSplit.mockResolvedValue({ id: 'split-1' })
  mocks.saveBodyMeasurement.mockResolvedValue(undefined)
  mocks.loadStrengthSessions.mockResolvedValue([])
  mocks.saveAccountSplit.mockResolvedValue(undefined)
  mocks.loadModeState.mockResolvedValue(null)
  mocks.saveModeState.mockResolvedValue(undefined)
  mocks.savePreferredMode.mockResolvedValue(undefined)
  mocks.loadGymPlaces.mockResolvedValue([])
  mocks.saveGymPlaceFromReplay.mockResolvedValue(undefined)
  mocks.restoreStrengthSessionFromBackup.mockResolvedValue({ status: 'saved', persisted: true })
})

describe('applyDataRestore write path', () => {
  it('aborts replace restore before any write when transactional cleanup fails', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error('cleanup failed') })
    const preview = basePreview({
      exercises: [exercise(10)],
      workoutPlans: [{
        weekStart: '2026-12-28', weekday: 'Monday', oldExerciseId: 10,
        customSets: 3, customReps: '8', notes: '', sortOrder: 1, completedAt: null,
      }],
      bodyMeasurements: [{
        id: '10000000-0000-4000-8000-000000000020', measured_on: '2026-12-31',
        metric: 'bodyweight', value: 72, secondary_value: null, unit: 'kg', side: null,
        note: null,
      }],
    })

    const result = await applyDataRestore(preview, { mode: 'replace', confirmReplace: true })

    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith('clear_user_restore_data')
    expect(result.failed).toBe(1)
    expect(result.errors).toEqual(['cleanup failed'])
    expect(result.warnings).toContain('Restore stopped before writing any data because existing data could not be cleared.')
    expect(result.imported).toMatchObject({ exercises: 0, workoutPlans: 0, bodyMeasurements: 0 })
    expect(mocks.loadExerciseLibrary).not.toHaveBeenCalled()
    expect(mocks.addExercise).not.toHaveBeenCalled()
    expect(mocks.saveBodyMeasurement).not.toHaveBeenCalled()
    expect(mocks.clearUserReadCache).not.toHaveBeenCalled()
    expect(mocks.setActiveOfflineUser).toHaveBeenCalledWith(USER_ID)
  })

  it('fails before server writes when offline user state cannot be cleared', async () => {
    mocks.clearOfflineUserData.mockRejectedValueOnce(new Error('idb blocked'))
    const preview = basePreview({ exercises: [exercise(10)] })

    await expect(applyDataRestore(preview, { mode: 'replace', confirmReplace: true }))
      .rejects.toThrow('Could not clear pending offline changes before restoring. Please try again.')
    expect(mocks.clearOfflineUserData).toHaveBeenCalledWith(USER_ID, { throwOnFailure: true })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.addExercise).not.toHaveBeenCalled()
  })

  it('orders offline wipe before server cleanup and resumes sync after replace restore', async () => {
    const order: string[] = []
    mocks.clearOfflineUserData.mockImplementation(async () => { order.push('offline-clear') })
    mocks.rpc.mockImplementation(async () => { order.push('server-clear'); return { data: {}, error: null } })
    mocks.loadExerciseLibrary.mockImplementation(async () => { order.push('load-library'); return [] })
    mocks.addExercise.mockImplementation(async () => { order.push('add-exercise'); return { id: 55 } })
    mocks.saveBodyMeasurement.mockImplementation(async () => { order.push('save-measurement') })
    mocks.clearUserReadCache.mockImplementation(async () => { order.push('read-cache-clear') })
    mocks.setActiveOfflineUser.mockImplementation(() => { order.push('resume-sync') })

    const result = await applyDataRestore(basePreview({
      exercises: [exercise(10)],
      bodyMeasurements: [{
        id: '10000000-0000-4000-8000-000000000020', measured_on: '2026-12-31',
        metric: 'bodyweight', value: 72, secondary_value: null, unit: 'kg', side: null,
        note: null,
      }],
    }), { mode: 'replace', confirmReplace: true })

    expect(result.failed).toBe(0)
    expect(result.imported).toMatchObject({ exercises: 1, bodyMeasurements: 1 })
    expect(order).toEqual([
      'offline-clear', 'server-clear', 'load-library', 'add-exercise',
      'save-measurement', 'read-cache-clear', 'resume-sync',
    ])
  })

  it('skips plans and strength sessions with missing exercise mappings instead of using donor ids', async () => {
    const preview = basePreview({
      workoutPlans: [{
        weekStart: '2026-12-28', weekday: 'Monday', oldExerciseId: 10,
        customSets: 3, customReps: '8', notes: '', sortOrder: 1, completedAt: null,
      }],
      strengthSessions: [strengthSession('10000000-0000-4000-8000-000000000601', 10)],
    })

    const result = await applyDataRestore(preview, { mode: 'merge' })

    expect(result.failed).toBe(2)
    expect(result.skipped).toMatchObject({ workoutPlans: 1, strengthSessions: 1 })
    expect(result.imported).toMatchObject({ workoutPlans: 0, strengthSessions: 0 })
    expect(result.errors.join(' ')).toMatch(/exercise 10 was not restored/)
    expect(result.errors.join(' ')).toMatch(/exercise 10 was not restored/)
    expect(mocks.loadWeekWorkout).not.toHaveBeenCalled()
    expect(mocks.addWorkoutSlot).not.toHaveBeenCalled()
    expect(mocks.restoreStrengthSessionFromBackup).not.toHaveBeenCalled()
  })

  it('remaps strength exercise ids and counts only persisted sessions, handling duplicate/conflict outcomes', async () => {
    mocks.loadExerciseLibrary.mockResolvedValue([{ id: 77, name: 'Incline Press', slug: 'incline-press' }])
    mocks.restoreStrengthSessionFromBackup
      .mockResolvedValueOnce({ status: 'duplicate', persisted: false })
      .mockResolvedValueOnce({ status: 'saved', persisted: true })
      .mockResolvedValueOnce({ status: 'conflict', persisted: false })

    const preview = basePreview({
      exercises: [exercise(10)],
      strengthSessions: [
        strengthSession('10000000-0000-4000-8000-000000000611', 10, 'src-dup'),
        strengthSession('10000000-0000-4000-8000-000000000612', 10, 'src-ok'),
        strengthSession('10000000-0000-4000-8000-000000000613', 10, 'src-conflict'),
      ],
    })

    const result = await applyDataRestore(preview, { mode: 'merge' })

    expect(result.imported.strengthSessions).toBe(1)
    expect(result.skipped.strengthSessions).toBe(2)
    expect(result.failed).toBe(1)
    expect(result.warnings.join(' ')).toMatch(/same source id/)
    expect(result.errors.join(' ')).toMatch(/could not be restored \(conflict\)/)
    expect(mocks.restoreStrengthSessionFromBackup).toHaveBeenCalledTimes(3)
    const firstSession = mocks.restoreStrengthSessionFromBackup.mock.calls[0][1]
    expect(firstSession.exercises[0].exerciseId).toBe(77)
    expect(mocks.restoreStrengthSessionFromBackup.mock.calls[0][2]).toEqual({ replace: false })
  })

  it('uses restore_strength_session in replace mode after cleanup', async () => {
    mocks.loadExerciseLibrary.mockResolvedValue([{ id: 77, name: 'Incline Press', slug: 'incline-press' }])
    const preview = basePreview({
      exercises: [exercise(10)],
      strengthSessions: [strengthSession('10000000-0000-4000-8000-000000000611', 10)],
    })

    const result = await applyDataRestore(preview, { mode: 'replace', confirmReplace: true })

    expect(result.failed).toBe(0)
    expect(result.imported.strengthSessions).toBe(1)
    expect(mocks.rpc).toHaveBeenCalledWith('clear_user_restore_data')
    expect(mocks.restoreStrengthSessionFromBackup).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        exercises: [expect.objectContaining({ exerciseId: 77 })],
      }),
      { replace: true },
    )
  })

  it('merges mode state idempotently: identical payloads are skipped, changed/replace payloads are saved', async () => {
    const payload = { notes: 'Keep it simple' } as Json
    mocks.loadModeState.mockResolvedValue(payload)

    const mergeResult = await applyDataRestore(basePreview({ modeState: { paper: payload } }), { mode: 'merge' })
    expect(mergeResult.skipped.modeState).toBe(1)
    expect(mergeResult.imported.modeState).toBe(0)
    expect(mocks.saveModeState).not.toHaveBeenCalled()
    expect(mocks.loadModeState).toHaveBeenCalledWith(USER_ID, 'paper')

    const replaceResult = await applyDataRestore(basePreview({ modeState: { paper: payload } }), {
      mode: 'replace', confirmReplace: true,
    })
    expect(replaceResult.imported.modeState).toBe(1)
    expect(replaceResult.skipped.modeState).toBe(0)
    expect(mocks.saveModeState).toHaveBeenCalledWith(USER_ID, 'paper', payload)

    mocks.saveModeState.mockClear()
    mocks.loadModeState.mockResolvedValue({ notes: 'Changed' })
    const changedResult = await applyDataRestore(basePreview({ modeState: { paper: payload } }), { mode: 'merge' })
    expect(changedResult.imported.modeState).toBe(1)
    expect(mocks.saveModeState).toHaveBeenCalledWith(USER_ID, 'paper', payload)
  })
})
