import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb, type DbResult } from './db'
import { readThroughCache } from './offline/readCache'
import type { Json } from '../types/json'
import { loadStrengthSessions } from './strengthSessions'
import { loadGymPlaces } from './gymPlaceRead'
import type { DataExportSnapshot } from './dataExport'

// ─── Data export loader (network-first with offline cache fallback) ───────────
// Each section is read through the existing read-through cache so an export
// can still be produced from the last synced data while the device is offline.

const PAGE_SIZE = 500
const MAX_PAGES = 100

async function collectPages<T>(
  loadPage: (offset: number, limit: number) => Promise<DbResult<unknown>>,
  fallback: string,
): Promise<T[]> {
  const rows: T[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = page * PAGE_SIZE
    const result = await runDb<unknown>(
      () => loadPage(offset, PAGE_SIZE),
      { fallback },
    )
    const pageRows = Array.isArray(result) ? (result as T[]) : []
    rows.push(...pageRows)
    if (pageRows.length < PAGE_SIZE) break
  }
  return rows
}

interface ProfileExportRow {
  username: string | null
  preferred_mode: string | null
  week_split: Json | null
}

interface WorkoutPlanExportRow {
  id: number
  week_start: string
  weekday: string
  exercise_id: number
  custom_sets: number | null
  custom_reps: string | null
  notes: string
  sort_order: number
  completed_at: string | null
  created_at: string
}

interface DayCompletionExportRow {
  id: number
  week_start: string
  weekday: string
  completed_at: string | null
}

interface ExerciseExportRow {
  id: number
  slug: string | null
  name: string
  description: string
  exercise_type: string
  impact_areas: string[]
  primary_muscles: string[]
  secondary_muscles: string[]
  equipment: string[]
  difficulty: string | null
  instructions: string[]
  aliases: string[]
  default_sets: number
  default_reps: string
  sort_order: number
  is_starter: boolean
  archived_at: string | null
  created_at: string
}

interface SavedSplitExportRow {
  id: string
  name: string
  days: Json
  created_at: string
  updated_at: string
}

interface ModeStateExportRow {
  mode_id: string
  payload: Json
}

interface BodyMeasurementExportRow {
  id: string
  measured_on: string
  metric: string
  value: number
  secondary_value: number | null
  unit: string
  side: string | null
  note: string | null
  created_at: string
}

/** Loads every export section for the signed-in user. */
export async function loadDataExportSnapshot(): Promise<DataExportSnapshot> {
  const userId = await getAuthUserId()

  const [profile, workoutPlans, dayCompletions, exerciseLibraryOwned, savedWeekSplits, modeState, bodyMeasurements, strengthSessions, gymPlaces] =
    await Promise.all([
      readThroughCache<ProfileExportRow | null>(userId, 'export:profile', async () => {
        const row = await runDb<ProfileExportRow | null>(
          async () => {
            const { data, error } = await supabase
              .from('user_profiles')
              .select('username, preferred_mode, week_split')
              .eq('id', userId)
              .maybeSingle()
            return { data: (data as ProfileExportRow | null) ?? null, error }
          },
          { fallback: 'Could not load your profile for export.' },
        )
        return row ?? null
      }),

      readThroughCache(userId, 'export:workoutPlans', () =>
        collectPages<WorkoutPlanExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('workout_plans')
              .select('id, week_start, weekday, exercise_id, custom_sets, custom_reps, notes, sort_order, completed_at, created_at')
              .eq('user_id', userId)
              .order('week_start', { ascending: true })
              .order('weekday', { ascending: true })
              .order('sort_order', { ascending: true })
              .order('id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your workout plans for export.',
        )),

      readThroughCache(userId, 'export:dayCompletions', () =>
        collectPages<DayCompletionExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('workout_day_completions')
              .select('id, week_start, weekday, completed_at')
              .eq('user_id', userId)
              .order('week_start', { ascending: true })
              .order('weekday', { ascending: true })
              .order('id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your day completions for export.',
        )),

      readThroughCache(userId, 'export:exerciseLibraryOwned', () =>
        collectPages<ExerciseExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('exercise_library')
              .select('id, slug, name, description, exercise_type, impact_areas, primary_muscles, secondary_muscles, equipment, difficulty, instructions, aliases, default_sets, default_reps, sort_order, is_starter, archived_at, created_at')
              .eq('created_by', userId)
              .order('id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your exercises for export.',
        )),

      readThroughCache(userId, 'export:savedWeekSplits', () =>
        collectPages<SavedSplitExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('saved_week_splits')
              .select('id, name, days, created_at, updated_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: true })
              .order('id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your saved splits for export.',
        )),

      readThroughCache(userId, 'export:modeState', () =>
        collectPages<ModeStateExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('user_mode_state')
              .select('mode_id, payload')
              .eq('user_id', userId)
              .order('mode_id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your saved mode data for export.',
        )),

      readThroughCache(userId, 'export:bodyMeasurements', () =>
        collectPages<BodyMeasurementExportRow>(
          async (offset, limit) => {
            const { data, error } = await supabase
              .from('body_measurements')
              .select('id, measured_on, metric, value, secondary_value, unit, side, note, created_at')
              .eq('user_id', userId)
              .order('measured_on', { ascending: true })
              .order('created_at', { ascending: true })
              .order('id', { ascending: true })
              .range(offset, offset + limit - 1)
            return { data: data ?? [], error }
          },
          'Could not load your measurements for export.',
        )),

      loadStrengthSessions(),
      loadGymPlaces().catch(() => []),
    ])

  const modeMap: Record<string, Json> = {}
  for (const row of modeState) modeMap[row.mode_id] = row.payload

  return {
    profile: profile
      ? {
          username: profile.username,
          preferredMode: profile.preferred_mode,
          weekSplit: profile.week_split,
        }
      : null,
    workoutPlans: workoutPlans.map(row => ({
      id: row.id,
      weekStart: row.week_start,
      weekday: row.weekday,
      exerciseId: row.exercise_id,
      customSets: row.custom_sets,
      customReps: row.custom_reps,
      notes: row.notes,
      sortOrder: row.sort_order,
      completedAt: row.completed_at,
      createdAt: row.created_at,
    })),
    dayCompletions: dayCompletions.map(row => ({
      id: row.id,
      weekStart: row.week_start,
      weekday: row.weekday,
      completedAt: row.completed_at,
    })),
    exerciseLibraryOwned: exerciseLibraryOwned.map(row => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      exerciseType: row.exercise_type,
      impactAreas: row.impact_areas ?? [],
      primaryMuscles: row.primary_muscles ?? [],
      secondaryMuscles: row.secondary_muscles ?? [],
      equipment: row.equipment ?? [],
      difficulty: row.difficulty,
      instructions: row.instructions ?? [],
      aliases: row.aliases ?? [],
      defaultSets: row.default_sets,
      defaultReps: row.default_reps,
      sortOrder: row.sort_order,
      isStarter: row.is_starter === true,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
    })),
    savedWeekSplits: savedWeekSplits.map(row => ({
      id: row.id,
      name: row.name,
      days: row.days,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    modeState: modeMap,
    bodyMeasurements: bodyMeasurements.map(row => ({
      id: row.id,
      measuredOn: row.measured_on,
      metric: row.metric,
      value: Number(row.value),
      secondaryValue: row.secondary_value === null ? null : Number(row.secondary_value),
      unit: row.unit,
      side: row.side,
      note: row.note,
      createdAt: row.created_at,
    })),
    strengthSessions,
    gymPlaces,
  }
}
