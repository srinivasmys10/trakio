import type { ExerciseType } from '../../types'
import type { CanonicalMuscle } from '../muscles'
import type { DayNode, ModeExercise } from '../data'

// Pure helpers for Camp Eight: turn planned sets and completions into altitude
// so every screen reads from the same tiny elevation model.

export const CAMP_NAMES = [
  'Base Camp', 'Moraine Camp', 'Pine Terrace', 'Granite Ledge',
  'Snow Col', 'High Camp', 'Summit',
] as const

export const CAMP_BASE_ALT = 1480
export const CAMP_METRES_PER_SET = 120

export interface CampSlotLike {
  sets: number
  done: boolean
}

export interface CampDayLike {
  slots: readonly CampSlotLike[]
  complete: boolean
}

export interface CampDayStats {
  index: number
  name: string
  plannedSets: number
  doneSets: number
  doneSlots: number
  totalSlots: number
  altitude: number
  reached: number
  pct: number
  complete: boolean
  hasPlan: boolean
}

export function campDayStats(day: CampDayLike, index: number): CampDayStats {
  const plannedSets = day.slots.reduce((sum, slot) => sum + Math.max(0, slot.sets), 0)
  const doneSets = day.slots.reduce((sum, slot) => sum + (slot.done ? Math.max(0, slot.sets) : 0), 0)
  const doneSlots = day.slots.filter(slot => slot.done).length
  const totalSlots = day.slots.length
  const hasPlan = totalSlots > 0
  return {
    index,
    name: CAMP_NAMES[Math.min(index, CAMP_NAMES.length - 1)] ?? `Camp ${index + 1}`,
    plannedSets,
    doneSets,
    doneSlots,
    totalSlots,
    altitude: CAMP_BASE_ALT + plannedSets * CAMP_METRES_PER_SET,
    reached: CAMP_BASE_ALT + doneSets * CAMP_METRES_PER_SET,
    pct: totalSlots > 0 ? Math.round((doneSlots / totalSlots) * 100) : 0,
    complete: day.complete || (hasPlan && doneSlots === totalSlots),
    hasPlan,
  }
}

export interface CampWeekTotals {
  stats: CampDayStats[]
  plannedSets: number
  doneSets: number
  plannedGain: number
  gained: number
  summits: number
  doneSlots: number
  totalSlots: number
  pct: number
}

export function campWeekTotals(days: readonly CampDayLike[]): CampWeekTotals {
  const stats = days.map((day, index) => campDayStats(day, index))
  const plannedSets = stats.reduce((sum, day) => sum + day.plannedSets, 0)
  const doneSets = stats.reduce((sum, day) => sum + day.doneSets, 0)
  const doneSlots = stats.reduce((sum, day) => sum + day.doneSlots, 0)
  const totalSlots = stats.reduce((sum, day) => sum + day.totalSlots, 0)
  return {
    stats,
    plannedSets,
    doneSets,
    plannedGain: plannedSets * CAMP_METRES_PER_SET,
    gained: doneSets * CAMP_METRES_PER_SET,
    summits: stats.filter(day => day.complete && day.hasPlan).length,
    doneSlots,
    totalSlots,
    pct: totalSlots > 0 ? Math.round((doneSlots / totalSlots) * 100) : 0,
  }
}

export interface CampProfilePoint {
  x: number
  yPlanned: number
  yReached: number
  stats: CampDayStats
}

/** Seven camp elevations plotted as a ridge profile in an SVG box. */
export function campProfile(
  days: readonly CampDayLike[],
  width = 760,
  height = 240,
  padX = 34,
  padTop = 28,
  padBottom = 30,
): CampProfilePoint[] {
  const stats = days.map((day, index) => campDayStats(day, index))
  if (stats.length === 0) return []
  const highest = Math.max(...stats.map(day => day.altitude), CAMP_BASE_ALT + CAMP_METRES_PER_SET)
  const lowest = Math.min(...stats.map(day => day.reached), CAMP_BASE_ALT) - CAMP_METRES_PER_SET
  const span = Math.max(1, highest - lowest)
  const innerW = Math.max(1, width - padX * 2)
  const innerH = Math.max(1, height - padTop - padBottom)
  return stats.map((day, index) => {
    const x = stats.length === 1 ? width / 2 : padX + (index / (stats.length - 1)) * innerW
    const yPlanned = height - padBottom - ((day.altitude - lowest) / span) * innerH
    const yReached = height - padBottom - ((day.reached - lowest) / span) * innerH
    return { x, yPlanned, yReached, stats: day }
  })
}

export function linePath(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (points.length === 0) return ''
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
}

export function areaPath(points: ReadonlyArray<{ x: number; y: number }>, baselineY: number): string {
  if (points.length === 0) return ''
  const first = points[0]
  const last = points[points.length - 1]
  return `${linePath(points)} L${last.x.toFixed(1)} ${baselineY.toFixed(1)} L${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`
}

export function formatMetres(metres: number): string {
  return `${Math.round(metres).toLocaleString('en-US')} m`
}

// ─── Outfitter gear cards ───────────────────────────────────────────────────

export const GEAR_KINDS = ['rope', 'boot', 'axe', 'pack', 'flask', 'compass', 'shell', 'chalk'] as const
export type GearKind = (typeof GEAR_KINDS)[number]

export const GEAR_LABELS: Record<GearKind, string> = {
  rope: 'Rope work',
  boot: 'Approach boot',
  axe: 'Ice axe',
  pack: 'Haul pack',
  flask: 'Flask',
  compass: 'Compass',
  shell: 'Storm shell',
  chalk: 'Chalk bag',
}

const GEAR_BY_TYPE: Record<ExerciseType, readonly GearKind[]> = {
  upper_body: ['chalk', 'rope', 'pack'],
  lower_body: ['boot', 'axe', 'rope'],
  core: ['rope', 'pack', 'compass'],
  cardio: ['flask', 'shell', 'boot'],
  full_body: ['pack', 'axe', 'rope'],
  flexibility: ['compass', 'rope', 'shell'],
  other: ['compass', 'pack', 'flask'],
}

export type GearExercise = Pick<ModeExercise, 'id' | 'exerciseType'> & { muscles?: readonly CanonicalMuscle[] }

/** Deterministic gear label from exercise id, type and primary muscle. */
export function gearKind(ex: GearExercise): GearKind {
  const options = GEAR_BY_TYPE[ex.exerciseType] ?? GEAR_BY_TYPE.other
  const muscle = ex.muscles?.[0] ?? ''
  let hash = Math.abs(ex.id) + muscle.length * 3
  for (let i = 0; i < muscle.length; i++) hash += muscle.charCodeAt(i)
  return options[hash % options.length]
}

/** Whether a day has work that could be moved to another camp. */
export function campHasRoom(day: Pick<DayNode, 'slots' | 'complete'>): boolean {
  return !day.complete && day.slots.some(slot => !slot.done)
}
