import type { ExerciseLibraryItem } from '../../types'

// ─── Group by impacted muscle area ────────────────────────────────────────────
// An exercise is filed under its FIRST impact area (its primary muscle), so it
// appears once. Common muscles sort in a sensible body order; others follow A–Z;
// exercises with no tags go last.

const AREA_ORDER = [
  'chest', 'shoulders', 'delts', 'back', 'lats', 'traps', 'biceps', 'triceps', 'forearms',
  'core', 'abs', 'obliques', 'lower back', 'glutes', 'quads', 'hamstrings', 'calves', 'hip flexors',
]

export const areaKey = (ex: ExerciseLibraryItem): string => (ex.impact_areas[0] ?? '').trim().toLowerCase()

export const areaLabel = (k: string): string =>
  k ? k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Untagged'

export interface AreaGroup<T> {
  key: string
  label: string
  items: T[]
}

export function groupByArea<T>(items: T[], get: (t: T) => ExerciseLibraryItem): AreaGroup<T>[] {
  const map = new Map<string, T[]>()
  for (const it of items) {
    const k = areaKey(get(it))
    map.set(k, [...(map.get(k) ?? []), it])
  }
  const rank = (k: string) => {
    const i = AREA_ORDER.indexOf(k)
    return i === -1 ? AREA_ORDER.length : i
  }
  return [...map.entries()]
    .sort(([a], [b]) => {
      if (!a) return 1
      if (!b) return -1
      return rank(a) - rank(b) || a.localeCompare(b)
    })
    .map(([key, groupItems]) => ({ key, label: areaLabel(key), items: groupItems }))
}
