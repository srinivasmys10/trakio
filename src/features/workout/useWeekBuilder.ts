import { useMemo, useState } from 'react'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { newBuildSeed, type BuildFocusId } from '../../lib/workoutBuilder'
import {
  MAX_FOCUSES_PER_DAY, SPLIT_PRESETS, buildWeekPicks, clampCount, matchingPreset, newWeekSeeds,
  overlapWarnings, picksToAdd, rebuildDay, runConflicts, splitFromPreset, swapDays,
  swapPick, type DaySpec, type WeekBuildContext, type WeekPicks, type WeekSplit,
} from '../../lib/weekSplit'
import { useSavedSplit } from './splitStore'
import type { ExerciseLibraryItem, Weekday } from '../../types'

interface Options {
  exercises: readonly ExerciseLibraryItem[]
  /** Must be memoised by the caller. */
  existingByDay: Partial<Record<Weekday, readonly number[]>>
  recentlyDone: ReadonlyMap<number, string>
  weekStart: string
  runPlan: MarathonPlanDefinition | null
  /** Signed-in user; the split is saved to their account. */
  owner: string | null
}

/**
 * State for "Build my week": the split (saved to the account), the
 * previewed picks and the actions that change them. Until the first change the
 * preview is derived from fixed seeds, so it fills in as the library and the
 * week's slots load; after that the edited picks are kept as they are.
 */
export function useWeekBuilder({ exercises, existingByDay, recentlyDone, weekStart, runPlan, owner }: Options) {
  const saved = useSavedSplit(owner)
  const split = saved.split
  const [seeds] = useState(newWeekSeeds)
  const [edited, setEdited] = useState<WeekPicks | null>(null)
  const [rejected, setRejected] = useState<Partial<Record<Weekday, number[]>>>({})

  const ctx: WeekBuildContext = useMemo(
    () => ({ exercises, existingByDay, recentlyDone }),
    [exercises, existingByDay, recentlyDone],
  )
  const picks = useMemo(() => edited ?? buildWeekPicks(ctx, split, seeds), [edited, ctx, split, seeds])

  const saveSplit = (next: WeekSplit) => saved.setSplit(next)

  const clearRejected = (day?: Weekday) => {
    setRejected(current => {
      if (!day) return {}
      const next = { ...current }
      delete next[day]
      return next
    })
  }

  /** Uses a saved split: replaces the current split and rebuilds the preview. */
  const loadSplit = (next: WeekSplit) => {
    saveSplit(next)
    setEdited(buildWeekPicks(ctx, next, newWeekSeeds()))
    clearRejected()
  }

  const applyPreset = (presetId: string) => {
    const preset = SPLIT_PRESETS.find(item => item.id === presetId)
    if (!preset) return
    const next = splitFromPreset(preset)
    saveSplit(next)
    setEdited(buildWeekPicks(ctx, next, newWeekSeeds()))
    clearRejected()
  }

  const updateDay = (day: Weekday, patch: Partial<DaySpec>) => {
    const next = { ...split, [day]: { ...split[day], ...patch } }
    saveSplit(next)
    setEdited(rebuildDay(ctx, next, picks, day, newBuildSeed()))
    clearRejected(day)
  }

  /** Sets the first (slot 0) or second (slot 1) focus; null removes the second. */
  const setFocus = (day: Weekday, slot: 0 | 1, focus: BuildFocusId | null) => {
    const current = split[day].focuses
    let focuses: BuildFocusId[]
    if (slot === 0) {
      if (!focus) return
      focuses = [focus, ...current.slice(1).filter(f => f !== focus)]
    } else {
      focuses = focus && focus !== current[0] ? [current[0], focus] : [current[0]]
    }
    updateDay(day, { focuses: focuses.slice(0, MAX_FOCUSES_PER_DAY) })
  }

  const shuffleDay = (day: Weekday) => {
    setEdited(rebuildDay(ctx, split, picks, day, newBuildSeed()))
    clearRejected(day)
  }

  const shuffleWeek = () => {
    setEdited(buildWeekPicks(ctx, split, newWeekSeeds()))
    clearRejected()
  }

  /** Swaps one exercise; returns false when there is nothing else to offer. */
  const swap = (day: Weekday, index: number): boolean => {
    const old = picks[day][index]
    if (!old) return false
    const tried = [...(rejected[day] ?? []), old.exerciseId]
    // Once every option has been tried, start the round again.
    const next = swapPick(ctx, split, picks, day, index, newBuildSeed(), tried)
      ?? swapPick(ctx, split, picks, day, index, newBuildSeed(), [old.exerciseId])
    if (!next) return false
    setEdited(next)
    setRejected(current => ({ ...current, [day]: tried }))
    return true
  }

  const moveDay = (a: Weekday, b: Weekday) => {
    const result = swapDays(split, picks, a, b)
    saveSplit(result.split)
    setEdited(result.picks)
    clearRejected()
  }

  const toAdd = useMemo(() => picksToAdd(ctx, picks), [ctx, picks])
  const warnings = useMemo(() => overlapWarnings(ctx, picks), [ctx, picks])
  const conflicts = useMemo(() => runConflicts(ctx, picks, runPlan, weekStart), [ctx, picks, runPlan, weekStart])

  return {
    split,
    syncStatus: saved.status,
    picks,
    presetId: matchingPreset(split)?.id ?? null,
    toAdd,
    total: toAdd.reduce((sum, entry) => sum + entry.exerciseIds.length, 0),
    warnings,
    conflicts,
    applyPreset,
    loadSplit,
    toggleDay: (day: Weekday) => updateDay(day, { enabled: !split[day].enabled }),
    setFocus,
    setCount: (day: Weekday, count: number) => updateDay(day, { count: clampCount(count) }),
    shuffleDay,
    shuffleWeek,
    swap,
    moveDay,
  }
}

export type WeekBuilderState = ReturnType<typeof useWeekBuilder>
