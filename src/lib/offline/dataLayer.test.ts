import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('../supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://example.supabase.co',
}))
vi.mock('../auth', () => ({ getAuthUserId: authIdMock }))

import {
  addWorkoutSlot, clearActivityCache, clearLastPerformedCache, clearWorkoutDay, loadDayCompletions,
  loadWeekWorkout, removeWorkoutSlot, setDayCompletion, setWorkoutSlotsCompleted, updateWorkoutSlot,
} from '../workoutPlan'
import { clearExerciseCache } from '../exerciseLibrary'
import { loadFavourites, setFavourite } from '../favourites'
import { deleteModeState, loadModeState, saveModeState } from '../modeState'
import {
  addFreeRun, deleteFreeRun, loadActiveEnrollment, loadFreeRuns, startEnrollment, stopEnrollment,
  updateFreeRun,
} from '../running'
import { deleteRunLog, loadRunLogs, saveRunLog } from '../runLogs'
import { loadMarathonProgress, setMarathonDate } from '../marathonProgress'
import { startOptions } from '../../data/runningPlans'
import { localISO } from '../dates'
import { listMutations } from './queue'
import { MUTATION_TYPES } from './mutationTypes'
import { getCachedValue } from './readCache'
import { resetOfflineStorageForTests } from './storage'

const WEEK = '2026-10-05'

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
  clearExerciseCache()
  clearLastPerformedCache()
  clearActivityCache()
  vi.stubGlobal('navigator', { onLine: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('workout planner offline queue and cache', () => {
  it('creates local slots with negative IDs, increments order and persists the week cache', async () => {
    const first = await addWorkoutSlot({
      week_start: WEEK, weekday: 'Monday', exercise_id: 7,
      custom_sets: 4, custom_reps: '8', notes: 'tempo',
    })
    const second = await addWorkoutSlot({
      week_start: WEEK, weekday: 'Monday', exercise_id: 8,
      custom_sets: null, custom_reps: null, notes: '',
    })

    expect(first.id).toBe(-1)
    expect(second.id).toBe(-2)
    expect(first).toMatchObject({ weekday: 'Monday', exercise_id: 7, custom_sets: 4, custom_reps: '8', sort_order: 1 })
    expect(second.sort_order).toBe(2)
    expect(first.exercise.name).toBe('Unknown exercise')

    const queued = await listMutations('user-1')
    expect(queued).toHaveLength(2)
    expect(queued[0].type).toBe(MUTATION_TYPES.slotAdd)
    expect(queued[0].payload).toMatchObject({
      entries: [expect.objectContaining({
        localId: -1, weekStart: WEEK, weekday: 'Monday', exerciseId: 7,
        customSets: 4, customReps: '8', notes: 'tempo', sortOrder: 1,
      })],
    })
    expect(queued[1].payload).toMatchObject({
      entries: [expect.objectContaining({ localId: -2, sortOrder: 2 })],
    })

    const cached = await loadWeekWorkout(WEEK)
    expect(cached.map(slot => slot.id)).toEqual([-1, -2])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('applies completion, edits, removal, day completion and day clear optimistically offline', async () => {
    const slot = await addWorkoutSlot({
      week_start: WEEK, weekday: 'Monday', exercise_id: 7,
      custom_sets: 3, custom_reps: '10', notes: '',
    })

    await setWorkoutSlotsCompleted([slot.id], true, '2026-10-05T10:00:00.000Z')
    expect((await loadWeekWorkout(WEEK))[0].completed).toBe(true)
    await updateWorkoutSlot(slot.id, { notes: 'updated', custom_sets: 5 })
    const cached = (await loadWeekWorkout(WEEK))[0]
    expect(cached).toMatchObject({ notes: 'updated', custom_sets: 5, completed: true })

    const day = await setDayCompletion(WEEK, 'Tuesday', true)
    expect(day?.id).toBeLessThan(0)
    expect(await loadDayCompletions(WEEK)).toEqual([day])
    await setDayCompletion(WEEK, 'Tuesday', false)
    expect(await loadDayCompletions(WEEK)).toEqual([])

    await removeWorkoutSlot(slot.id)
    expect(await loadWeekWorkout(WEEK)).toEqual([])

    const another = await addWorkoutSlot({
      week_start: WEEK, weekday: 'Wednesday', exercise_id: 8,
      custom_sets: null, custom_reps: null, notes: '',
    })
    await setDayCompletion(WEEK, 'Wednesday', true)
    await clearWorkoutDay(WEEK, 'Wednesday')
    expect(await loadWeekWorkout(WEEK)).toEqual([])
    expect(await loadDayCompletions(WEEK)).toEqual([])
    expect(another.id).toBeLessThan(0)

    const types = (await listMutations('user-1')).map(mutation => mutation.type)
    expect(types).toEqual([
      MUTATION_TYPES.slotAdd,
      MUTATION_TYPES.slotComplete,
      MUTATION_TYPES.slotUpdate,
      MUTATION_TYPES.dayComplete,
      MUTATION_TYPES.dayComplete,
      MUTATION_TYPES.slotRemove,
      MUTATION_TYPES.slotAdd,
      MUTATION_TYPES.dayComplete,
      MUTATION_TYPES.dayClear,
    ])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('keeps mutation order for repeated offline edits so replay applies the latest write last', async () => {
    const slot = await addWorkoutSlot({
      week_start: WEEK, weekday: 'Monday', exercise_id: 7,
      custom_sets: null, custom_reps: null, notes: 'first',
    })
    await updateWorkoutSlot(slot.id, { notes: 'second' })
    await updateWorkoutSlot(slot.id, { notes: 'third' })
    const updates = (await listMutations('user-1')).filter(mutation => mutation.type === MUTATION_TYPES.slotUpdate)
    expect(updates.map(mutation => (mutation.payload as { fields: { notes: string } }).fields.notes))
      .toEqual(['second', 'third'])
    expect((await loadWeekWorkout(WEEK))[0].notes).toBe('third')
  })
})

describe('favourites and mode state offline', () => {
  it('queues favourite toggles and serves the cached set offline', async () => {
    await setFavourite(7, true)
    await expect(loadFavourites()).resolves.toEqual(new Set([7]))
    await setFavourite(7, false)
    await expect(loadFavourites()).resolves.toEqual(new Set())

    const queued = await listMutations('user-1')
    expect(queued.map(mutation => mutation.type)).toEqual([MUTATION_TYPES.favouriteSet, MUTATION_TYPES.favouriteSet])
    expect(queued.map(mutation => mutation.payload)).toEqual([
      { exerciseId: 7, favourite: true },
      { exerciseId: 7, favourite: false },
    ])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('last-write-wins mode state offline and deletes only after explicit delete', async () => {
    await saveModeState('user-1', 'gauge', { v: 1 })
    await saveModeState('user-1', 'gauge', { v: 2, checkIns: { monday: true } })
    await expect(loadModeState('user-1', 'gauge')).resolves.toEqual({ v: 2, checkIns: { monday: true } })

    const queued = await listMutations('user-1')
    expect(queued.map(mutation => mutation.type)).toEqual([
      MUTATION_TYPES.modeStateSave, MUTATION_TYPES.modeStateSave,
    ])
    expect(queued.map(mutation => (mutation.payload as { payload: unknown }).payload)).toEqual([
      { v: 1 }, { v: 2, checkIns: { monday: true } },
    ])

    await deleteModeState('user-1', 'gauge')
    expect((await listMutations('user-1')).at(-1)?.type).toBe(MUTATION_TYPES.modeStateDelete)
    // Removing the cache entry means the next online read refetches.
    await expect(getCachedValue('user-1', 'mode:gauge')).resolves.toBeNull()
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })
})

describe('running, run logs and marathon progress offline', () => {
  it('queues free runs with UUID refs and supports local edit and delete offline, keeping walk type', async () => {
    const run = await addFreeRun({ activityType: 'walk', date: '2026-12-25', distanceM: 5000, durationS: 1500, notes: 'easy' })
    expect(run.id).toBe(-1)
    expect(run.activityType).toBe('walk')
    expect(run.ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    await expect(loadFreeRuns()).resolves.toEqual([run])

    const updated = await updateFreeRun(run.id, {
      activityType: 'run', date: '2026-12-26', distanceM: 6000, durationS: 1800, notes: 'steady',
    })
    expect(updated).toMatchObject({ id: -1, ref: run.ref, activityType: 'walk', date: '2026-12-26', distanceM: 6000 })
    await expect(loadFreeRuns()).resolves.toEqual([updated])

    await deleteFreeRun(run.id)
    await expect(loadFreeRuns()).resolves.toEqual([])
    const types = (await listMutations('user-1')).map(mutation => mutation.type)
    expect(types).toEqual([MUTATION_TYPES.freeRunAdd, MUTATION_TYPES.freeRunUpdate, MUTATION_TYPES.freeRunDelete])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('starts and stops a running plan offline using cached enrolment', async () => {
    const today = localISO(new Date())
    const start = startOptions(today).thisWeek
    const enrollment = await startEnrollment('sub-3-30', start)
    expect(enrollment.id).toBeLessThan(0)
    expect(enrollment).toMatchObject({ planId: 'sub-3-30', startDate: start })
    await expect(loadActiveEnrollment()).resolves.toEqual(enrollment)

    await stopEnrollment()
    await expect(loadActiveEnrollment()).resolves.toBeNull()
    const queued = await listMutations('user-1')
    expect(queued.map(mutation => mutation.type)).toEqual([
      MUTATION_TYPES.enrollmentStart, MUTATION_TYPES.enrollmentStop,
    ])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('queues run logs and marathon progress and serves cached values offline', async () => {
    const log = { date: '2026-12-25', distanceM: 10000, durationS: 2700, notes: 'long' }
    await saveRunLog('plan-a', log)
    await expect(loadRunLogs('plan-a')).resolves.toEqual(new Map([['2026-12-25', log]]))
    await deleteRunLog('plan-a', '2026-12-25')
    await expect(loadRunLogs('plan-a')).resolves.toEqual(new Map())

    await setMarathonDate('plan-a', '2026-12-25', true)
    await expect(loadMarathonProgress('plan-a')).resolves.toEqual(new Set(['2026-12-25']))
    await setMarathonDate('plan-a', '2026-12-25', false)
    await expect(loadMarathonProgress('plan-a')).resolves.toEqual(new Set())
    // Invalid dates are ignored without queueing.
    await setMarathonDate('plan-a', 'not-a-date', true)

    const types = (await listMutations('user-1')).map(mutation => mutation.type)
    expect(types).toEqual([
      MUTATION_TYPES.runLogSave, MUTATION_TYPES.runLogDelete,
      MUTATION_TYPES.marathonSet, MUTATION_TYPES.marathonSet,
    ])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('rejects invalid run log and free run inputs even offline', async () => {
    await expect(saveRunLog('plan-a', {
      date: 'bad', distanceM: 1, durationS: 1, notes: null,
    })).rejects.toMatchObject({ code: 'validation' })
    await expect(addFreeRun({ date: '2026-12-25', distanceM: null, durationS: null, notes: null }))
      .rejects.toMatchObject({ code: 'validation' })
    expect(await listMutations('user-1')).toHaveLength(0)
  })
})
