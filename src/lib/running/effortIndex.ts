import { getAuthUserId } from '../auth'
import { getCachedValue, setCachedValue } from '../offline/readCache'
import type { EffortTimes } from './bestEfforts'

// ─── Best-effort times per run, for personal-record badges (M13) ─────────────
// Device-local and account-scoped: filled in as runs are opened on this
// device (best efforts need the run's stream). Ranks are "among runs this
// device has seen"; the detail page says so.

const KEY = 'bestEfforts:index'

export async function loadEffortIndex(): Promise<Record<string, EffortTimes>> {
  return (await getCachedValue<Record<string, EffortTimes>>(await getAuthUserId(), KEY)) ?? {}
}

export async function saveRunEfforts(activityId: string, times: EffortTimes): Promise<Record<string, EffortTimes>> {
  const userId = await getAuthUserId()
  const index = (await getCachedValue<Record<string, EffortTimes>>(userId, KEY)) ?? {}
  index[activityId] = times
  await setCachedValue(userId, KEY, index)
  return index
}

export async function forgetRunEfforts(activityId: string): Promise<void> {
  const userId = await getAuthUserId()
  const index = (await getCachedValue<Record<string, EffortTimes>>(userId, KEY)) ?? {}
  if (!(activityId in index)) return
  delete index[activityId]
  await setCachedValue(userId, KEY, index)
}
