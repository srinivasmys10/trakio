import type { BodyMetric, BodyMetricUnit, BodySide, StrengthSessionInput, Weekday } from '../../types'
import type { RunLog } from '../runLogs'
import type { FreeRunInput } from '../running'
import type { ActivityType } from '../running/activityRecord'

// ─── Mutation payload contracts ───────────────────────────────────────────────
// Shared by the offline-aware data layer (producers) and the replay handlers.

export interface SlotAddEntry {
  localId: number
  weekStart: string
  weekday: Weekday
  exerciseId: number
  customSets: number | null
  customReps: string | null
  notes: string
  sortOrder: number
  completedAt?: string | null
}

export interface SlotAddManyPayload {
  entries: SlotAddEntry[]
}

export interface SlotCompletePayload {
  ids: number[]
  completed: boolean
  completedAt: string
}

export interface SlotUpdatePayload {
  id: number
  fields: {
    custom_sets?: number | null
    custom_reps?: string | null
    notes?: string
  }
}

export interface SlotRemovePayload {
  id: number
}

export interface DayCompletePayload {
  weekStart: string
  weekday: Weekday
  completed: boolean
}

export interface DayClearPayload {
  weekStart: string
  weekday: Weekday
}

export interface FreeRunAddPayload {
  localId: number
  ref: string
  activityType?: ActivityType
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
}

export interface FreeRunUpdatePayload {
  id: number
  input: FreeRunInput
}

export interface FreeRunDeletePayload {
  id: number
}

export interface EnrollmentStartPayload {
  planId: string
  startDate: string
  progressKey: string
}

export interface RunLogSavePayload {
  planId: string
  log: RunLog
}

export interface RunLogDeletePayload {
  planId: string
  date: string
}

export interface MarathonSetPayload {
  planId: string
  date: string
  completed: boolean
}

export interface FavouriteSetPayload {
  exerciseId: number
  favourite: boolean
}

export interface HiddenSetPayload {
  exerciseId: number
  hide: boolean
}

export interface ModeStateSavePayload {
  modeId: string
  payload: unknown
  /** Server revision the offline edit was based on; null when unknown. */
  expectedRevision?: number | null
}

export interface ModeStateDeletePayload {
  modeId: string
  expectedRevision?: number | null
}

/** Upload a locally saved rich run. The activity and stream are read from local storage at replay time. */
export interface RunActivitySavePayload {
  activityId: string
  /** Local id of the free_runs summary in the cache; mapped to the server id after sync. */
  freeRunLocalId: number
  /** Undo of a delete: clears the server tombstone. */
  restore: boolean
}

export interface RunActivityUpdatePayload {
  activityId: string
  title: string
  notes: string | null
  rpe: number | null
  clientUpdatedAt: string
}

export interface RunActivityDeletePayload {
  activityId: string
}

export interface BodyMeasurementSavePayload {
  id: string
  measured_on: string
  metric: BodyMetric
  value: number
  secondary_value: number | null
  unit: BodyMetricUnit
  side: BodySide | null
  note: string | null
}

export interface BodyMeasurementDeletePayload {
  id: string
}

export interface StrengthSessionSavePayload {
  session: StrengthSessionInput
}

export interface StrengthSessionDeletePayload {
  sessionId: string
}

export interface GymPlaceSavePayload {
  id: string
  name: string
  equipment: string[]
  plates: number[]
  bar_kg: number | null
  dumbbells_kg: number[]
}

export interface GymPlaceDeletePayload {
  id: string
}

export const MUTATION_TYPES = {
  slotAdd: 'slot.addMany',
  slotComplete: 'slot.complete',
  slotUpdate: 'slot.update',
  slotRemove: 'slot.remove',
  dayComplete: 'day.complete',
  dayClear: 'day.clear',
  freeRunAdd: 'freeRun.add',
  freeRunUpdate: 'freeRun.update',
  freeRunDelete: 'freeRun.delete',
  enrollmentStart: 'enrollment.start',
  enrollmentStop: 'enrollment.stop',
  runLogSave: 'runLog.save',
  runLogDelete: 'runLog.delete',
  marathonSet: 'marathon.set',
  favouriteSet: 'favourite.set',
  hiddenSet: 'hidden.set',
  modeStateSave: 'modeState.save',
  modeStateDelete: 'modeState.delete',
  runActivitySave: 'runActivity.save',
  runActivityUpdate: 'runActivity.update',
  runActivityDelete: 'runActivity.delete',
  bodyMeasurementSave: 'body.measurement.save',
  bodyMeasurementDelete: 'body.measurement.delete',
  strengthSessionSave: 'strength.session.save',
  strengthSessionDelete: 'strength.session.delete',
  gymPlaceSave: 'gym.place.save',
  gymPlaceDelete: 'gym.place.delete',
} as const
