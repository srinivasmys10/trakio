import { clearLocalUserData } from './localStore'

// ─── Account transition cleanup ───────────────────────────────────────────────
// Sign-out, session expiry and account switches must leave no previous user's
// cached data in memory, localStorage or the offline IndexedDB store on a
// shared device. Dynamic imports keep this helper free of import cycles.
// Rich run activities, streams and an in-progress recording are user-keyed
// IndexedDB records, so `clearOfflineUserData` removes them with the rest; the
// app asks before signing out while a run is recording (App.tsx).

export async function clearAccountLocalState(offlineUserId: string | null): Promise<void> {
  clearLocalUserData()

  // Stop a live recorder first so it cannot write the old account's run back
  // after the offline store is cleared.
  try {
    const { disposeActiveRecorderAndFlush } = await import('../features/running/record/recorderStore')
    await disposeActiveRecorderAndFlush()
  } catch {
    /* recorder never loaded */
  }

  try {
    const { clearOfflineUserData, setActiveOfflineUser } = await import('./offline/sync')
    if (offlineUserId) await clearOfflineUserData(offlineUserId)
    else setActiveOfflineUser(null)
  } catch {
    /* offline cleanup is best-effort */
  }

  try {
    const { clearExerciseCache } = await import('./exerciseLibrary')
    clearExerciseCache()
    const { clearHiddenExercises } = await import('./hiddenExercises')
    clearHiddenExercises()
    const { clearLastPerformedCache, clearActivityCache } = await import('./workoutPlan')
    clearLastPerformedCache()
    clearActivityCache()
    const { clearWorkoutPlanCache } = await import('../hooks/useWorkoutPlan')
    clearWorkoutPlanCache()
    const { clearSavedSplitStore } = await import('../features/workout/splitStore')
    clearSavedSplitStore()
  } catch {
    /* best-effort cache cleanup */
  }
}
