import { clearLocalUserData } from './localStore'
import { disposeActiveRecorderAndFlush } from '../features/running/record/recorderStore'
import { clearOfflineUserData, setActiveOfflineUser } from './offline/sync'
import { clearExerciseCache } from './exerciseLibrary'
import { clearHiddenExercises } from './hiddenExercises'
import { clearActivityCache } from './workoutActivity'
import { clearLastPerformedCache } from './workoutLastPerformed'
import { clearWorkoutPlanCache } from '../hooks/useWorkoutPlan'
import { clearSavedSplitStore } from '../features/workout/splitStore'

// ─── Account transition cleanup ───────────────────────────────────────────────
// Sign-out, session expiry and account switches must leave no previous user's
// cached data in memory, localStorage or the offline IndexedDB store on a
// shared device. These imports are intentionally static: the modules are
// already part of the account transition path, so dynamic imports could not
// create a separate lazy chunk (Vite emitted INEFFECTIVE_DYNAMIC_IMPORT).
// Rich run activities, streams and an in-progress recording are user-keyed
// IndexedDB records, so `clearOfflineUserData` removes them with the rest; the
// app asks before signing out while a run is recording (App.tsx).

export async function clearAccountLocalState(offlineUserId: string | null): Promise<void> {
  clearLocalUserData()

  // Stop a live recorder first so it cannot write the old account's run back
  // after the offline store is cleared.
  try {
    await disposeActiveRecorderAndFlush()
  } catch {
    /* recorder was never active */
  }

  try {
    if (offlineUserId) await clearOfflineUserData(offlineUserId)
    else setActiveOfflineUser(null)
  } catch {
    /* offline cleanup is best-effort */
  }

  try {
    clearExerciseCache()
    clearHiddenExercises()
    clearLastPerformedCache()
    clearActivityCache()
    clearWorkoutPlanCache()
    clearSavedSplitStore()
  } catch {
    /* best-effort cache cleanup */
  }
}
