import { clearLocalUserData } from './localStore'

// ─── Account transition cleanup ───────────────────────────────────────────────
// Sign-out, session expiry and account switches must leave no previous user's
// cached data in memory, localStorage or the offline IndexedDB store on a
// shared device. Dynamic imports keep this helper free of import cycles.

export async function clearAccountLocalState(offlineUserId: string | null): Promise<void> {
  clearLocalUserData()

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
