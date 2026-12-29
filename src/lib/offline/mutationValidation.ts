import { MUTATION_TYPES } from './mutationTypes'

// ─── Runtime validation for persisted offline mutations ──────────────────────
// Queue entries live in IndexedDB/localStorage and may have been written by an
// older build, a newer build, or been corrupted. Validate every payload before
// replay so one bad entry fails cleanly instead of sending garbage to Postgres.

const WEEKDAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])

type Obj = Record<string, unknown>

function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function isStr(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
function isNullableStr(value: unknown): boolean {
  return value === null || typeof value === 'string'
}
function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
function isNullableNum(value: unknown): boolean {
  return value === null || isNum(value)
}
function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean'
}
function isWeekday(value: unknown): boolean {
  return typeof value === 'string' && WEEKDAYS.has(value)
}
function isActivityType(value: unknown): boolean {
  return value === undefined || value === 'run' || value === 'walk'
}
function isStrArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}
function isNumArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(isNum)
}
function isFreeRunFields(value: unknown): boolean {
  return isObj(value)
    && isStr(value.date)
    && isNullableNum(value.distanceM ?? null)
    && isNullableNum(value.durationS ?? null)
    && isNullableStr(value.notes ?? null)
    && isActivityType(value.activityType)
}
function isRunLog(value: unknown): boolean {
  return isObj(value)
    && isStr(value.date)
    && isNullableNum(value.distanceM)
    && isNullableNum(value.durationS)
    && isNullableStr(value.notes)
}

const KNOWN_TYPES = new Set<string>(Object.values(MUTATION_TYPES))

export type MutationValidation = 'unknown-type' | string | null

/** Returns null when valid, `'unknown-type'`, or a short field error. */
export function validateMutationPayload(type: string, payload: unknown): MutationValidation {
  if (!KNOWN_TYPES.has(type)) return 'unknown-type'
  if (!isObj(payload)) return 'payload must be an object'
  switch (type) {
    case MUTATION_TYPES.slotAdd: {
      if (!Array.isArray(payload.entries)) return 'entries must be an array'
      for (const entry of payload.entries) {
        if (!isObj(entry)
          || !isNum(entry.localId)
          || !isStr(entry.weekStart)
          || !isWeekday(entry.weekday)
          || !isNum(entry.exerciseId)
          || !isNullableNum(entry.customSets ?? null)
          || !isNullableStr(entry.customReps ?? null)
          || typeof entry.notes !== 'string'
          || !isNum(entry.sortOrder)
          || !(entry.completedAt === undefined || entry.completedAt === null || typeof entry.completedAt === 'string')) {
          return 'invalid slot entry'
        }
      }
      return null
    }
    case MUTATION_TYPES.slotComplete:
      return isNumArray(payload.ids) && isBool(payload.completed) && typeof payload.completedAt === 'string'
        ? null : 'invalid slot completion'
    case MUTATION_TYPES.slotUpdate: {
      if (!isNum(payload.id) || !isObj(payload.fields)) return 'invalid slot update'
      const fields = payload.fields
      if ('custom_sets' in fields && !isNullableNum(fields.custom_sets)) return 'invalid custom_sets'
      if ('custom_reps' in fields && !isNullableStr(fields.custom_reps)) return 'invalid custom_reps'
      if ('notes' in fields && typeof fields.notes !== 'string') return 'invalid notes'
      return null
    }
    case MUTATION_TYPES.slotRemove:
      return isNum(payload.id) ? null : 'invalid slot id'
    case MUTATION_TYPES.dayComplete:
      return isStr(payload.weekStart) && isWeekday(payload.weekday) && isBool(payload.completed)
        ? null : 'invalid day completion'
    case MUTATION_TYPES.dayClear:
      return isStr(payload.weekStart) && isWeekday(payload.weekday) ? null : 'invalid day clear'
    case MUTATION_TYPES.freeRunAdd:
      return isNum(payload.localId) && isStr(payload.ref) && isActivityType(payload.activityType)
        && isFreeRunFields(payload)
        ? null : 'invalid run'
    case MUTATION_TYPES.freeRunUpdate:
      return isNum(payload.id) && isFreeRunFields(payload.input) ? null : 'invalid run update'
    case MUTATION_TYPES.freeRunDelete:
      return isNum(payload.id) ? null : 'invalid run id'
    case MUTATION_TYPES.enrollmentStart:
      return isStr(payload.planId) && isStr(payload.startDate) && isStr(payload.progressKey)
        ? null : 'invalid enrolment'
    case MUTATION_TYPES.enrollmentStop:
      return null
    case MUTATION_TYPES.runLogSave:
      return isStr(payload.planId) && isRunLog(payload.log) ? null : 'invalid run log'
    case MUTATION_TYPES.runLogDelete:
      return isStr(payload.planId) && isStr(payload.date) ? null : 'invalid run log delete'
    case MUTATION_TYPES.marathonSet:
      return isStr(payload.planId) && isStr(payload.date) && isBool(payload.completed)
        ? null : 'invalid marathon progress'
    case MUTATION_TYPES.favouriteSet:
      return isNum(payload.exerciseId) && isBool(payload.favourite) ? null : 'invalid favourite'
    case MUTATION_TYPES.hiddenSet:
      return isNum(payload.exerciseId) && isBool(payload.hide) ? null : 'invalid hidden exercise'
    case MUTATION_TYPES.modeStateSave:
      return isStr(payload.modeId) && isObj(payload.payload)
        && (payload.expectedRevision === undefined || payload.expectedRevision === null || isNum(payload.expectedRevision))
        ? null : 'invalid mode state'
    case MUTATION_TYPES.modeStateDelete:
      return isStr(payload.modeId)
        && (payload.expectedRevision === undefined || payload.expectedRevision === null || isNum(payload.expectedRevision))
        ? null : 'invalid mode state delete'
    case MUTATION_TYPES.runActivitySave:
      return isStr(payload.activityId) && isNum(payload.freeRunLocalId) && isBool(payload.restore)
        ? null : 'invalid run activity save'
    case MUTATION_TYPES.runActivityUpdate:
      return isStr(payload.activityId) && isStr(payload.title) && isNullableStr(payload.notes)
        && isNullableNum(payload.rpe) && isStr(payload.clientUpdatedAt)
        ? null : 'invalid run activity update'
    case MUTATION_TYPES.runActivityDelete:
      return isStr(payload.activityId) ? null : 'invalid run activity delete'
    default:
      return 'unknown-type'
  }
}

export { isStrArray }
