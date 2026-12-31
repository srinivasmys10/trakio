import { MUTATION_TYPES } from './mutationTypes'
import { validateStrengthSessionInput } from '../strengthModel'
import { validateGymPlaceInput } from '../gymPlaceModel'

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

const BODY_METRICS = new Set([
  'bodyweight', 'neck', 'shoulders', 'chest', 'upper_arm', 'forearm', 'waist', 'hips', 'thigh', 'calf',
  'body_fat', 'blood_pressure', 'resting_pulse',
])
const BODY_UNITS = new Set(['kg', 'cm', '%', 'mmHg', 'bpm'])
const BODY_SIDES = new Set(['left', 'right'])
const BODY_METRIC_UNITS: Record<string, string> = {
  bodyweight: 'kg', neck: 'cm', shoulders: 'cm', chest: 'cm', upper_arm: 'cm', forearm: 'cm',
  waist: 'cm', hips: 'cm', thigh: 'cm', calf: 'cm', body_fat: '%', blood_pressure: 'mmHg', resting_pulse: 'bpm',
}
const BODY_METRIC_RANGES: Record<string, [number, number]> = {
  bodyweight: [20, 500], neck: [5, 300], shoulders: [5, 300], chest: [5, 300], upper_arm: [5, 300],
  forearm: [5, 300], waist: [5, 300], hips: [5, 300], thigh: [5, 300], calf: [5, 300],
  body_fat: [1, 75], blood_pressure: [60, 260], resting_pulse: [20, 250],
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
    case MUTATION_TYPES.bodyMeasurementSave: {
      if (!isStr(payload.id) || !UUID.test(payload.id)) return 'invalid body measurement'
      if (typeof payload.measured_on !== 'string' || !ISO_DATE.test(payload.measured_on)) return 'invalid body measurement'
      if (!isStr(payload.metric) || !BODY_METRICS.has(payload.metric)) return 'invalid body measurement'
      if (!isStr(payload.unit) || !BODY_UNITS.has(payload.unit)) return 'invalid body measurement'
      if (BODY_METRIC_UNITS[payload.metric] !== payload.unit) return 'invalid body measurement'
      if (!isNum(payload.value)) return 'invalid body measurement'
      const [min, max] = BODY_METRIC_RANGES[payload.metric]
      if (payload.value < min || payload.value > max) return 'invalid body measurement'
      if (!isNullableNum(payload.secondary_value)) return 'invalid body measurement'
      if (payload.metric === 'blood_pressure') {
        if (payload.secondary_value === null || (payload.secondary_value as number) < 30 || (payload.secondary_value as number) > 180) {
          return 'invalid body measurement'
        }
      } else if (payload.secondary_value !== null && ((payload.secondary_value as number) <= 0 || (payload.secondary_value as number) > 500)) {
        return 'invalid body measurement'
      }
      if (!(payload.side === null || (typeof payload.side === 'string' && BODY_SIDES.has(payload.side)))) {
        return 'invalid body measurement'
      }
      if (!isNullableStr(payload.note) || (typeof payload.note === 'string' && payload.note.length > 500)) {
        return 'invalid body measurement'
      }
      return null
    }
    case MUTATION_TYPES.bodyMeasurementDelete:
      return isStr(payload.id) && UUID.test(payload.id) ? null : 'invalid body measurement delete'
    case MUTATION_TYPES.strengthSessionSave: {
      const error = validateStrengthSessionInput(payload.session)
      return error ? `invalid strength session: ${error}` : null
    }
    case MUTATION_TYPES.strengthSessionDelete:
      return isStr(payload.sessionId) && UUID.test(payload.sessionId) ? null : 'invalid strength session delete'
    case MUTATION_TYPES.gymPlaceSave: {
      const error = validateGymPlaceInput({
        id: typeof payload.id === 'string' ? payload.id : '',
        name: typeof payload.name === 'string' ? payload.name : '',
        equipment: isStrArray(payload.equipment) ? payload.equipment : [],
        plates: isNumArray(payload.plates) ? payload.plates : [],
        barKg: payload.bar_kg === null ? null : (isNum(payload.bar_kg) ? payload.bar_kg : Number.NaN),
        dumbbellsKg: isNumArray(payload.dumbbells_kg) ? payload.dumbbells_kg : [],
      })
      if (error) return `invalid gym place: ${error}`
      if (payload.bar_kg !== null && !isNum(payload.bar_kg)) return 'invalid gym place: bar'
      if (!isStrArray(payload.equipment) || !isNumArray(payload.plates) || !isNumArray(payload.dumbbells_kg)) {
        return 'invalid gym place: lists'
      }
      return null
    }
    case MUTATION_TYPES.gymPlaceDelete:
      return isStr(payload.id) && UUID.test(payload.id) ? null : 'invalid gym place delete'
    default:
      return 'unknown-type'
  }
}

export { isStrArray, UUID }
