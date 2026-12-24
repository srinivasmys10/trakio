import { localISO, mondayOf } from './dates'
import { getStoredSessionUser } from './auth'
import { loadExerciseLibrary } from './exerciseLibrary'
import { loadAllLastPerformed } from './workoutPlan'
import { loadHiddenExercises } from './hiddenExercises'
import { prefetchWorkoutPlan } from '../hooks/useWorkoutPlan'

/**
 * Starts the default planner's initial data requests before React renders.
 * The requests populate the same module caches the hooks read synchronously,
 * so the first commit can render real data. Failures are swallowed here; the
 * hooks retry and surface errors through their normal UI states.
 */
export async function prefetchInitialData(): Promise<void> {
  if (!getStoredSessionUser()) return
  const weekStart = localISO(mondayOf(new Date()))
  await Promise.allSettled([
    prefetchWorkoutPlan(weekStart),
    loadExerciseLibrary(),
    loadAllLastPerformed(),
    loadHiddenExercises(),
  ])
}
