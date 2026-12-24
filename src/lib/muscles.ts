// ─── Muscle names ────────────────────────────────────────────────────────────
// Impact areas are free text in this app ("delts", "Quadriceps", "abs"…). The
// modes group and filter by muscle, so spellings are folded onto one list.

export const CANONICAL_MUSCLES = [
  'shoulders', 'chest', 'triceps', 'biceps', 'forearms', 'back', 'lats', 'traps',
  'upper back', 'lower back', 'core', 'obliques', 'glutes', 'quads', 'hamstrings',
  'calves', 'hip flexors', 'adductors', 'full body', 'cardio',
] as const
export type CanonicalMuscle = (typeof CANONICAL_MUSCLES)[number]

const LABELS: Record<CanonicalMuscle, string> = {
  shoulders: 'Shoulders', chest: 'Chest', triceps: 'Triceps', biceps: 'Biceps',
  forearms: 'Forearms', back: 'Back', lats: 'Lats', traps: 'Traps',
  'upper back': 'Upper back', 'lower back': 'Lower back', core: 'Core', obliques: 'Obliques',
  glutes: 'Glutes', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves',
  'hip flexors': 'Hip flexors', adductors: 'Adductors', 'full body': 'Full body', cardio: 'Cardio',
}

/** Folds a free-text impact area onto the canonical list, or null if unknown. */
export function canonicalMuscle(raw: string): CanonicalMuscle | null {
  const a = raw.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!a) return null
  if (a.includes('delt') || a.includes('shoulder')) return 'shoulders'
  if (a.includes('chest') || a.includes('pec')) return 'chest'
  if (a.includes('tricep')) return 'triceps'
  if (a.includes('bicep')) return 'biceps'
  if (a.includes('forearm') || a.includes('grip')) return 'forearms'
  if (a.includes('quad')) return 'quads'
  if (a.includes('hamstring')) return 'hamstrings'
  if (a.includes('glute')) return 'glutes'
  if (a.includes('calf') || a.includes('calves')) return 'calves'
  if (a.includes('trap')) return 'traps'
  if (a.includes('lower back') || a.includes('erector')) return 'lower back'
  if (a.includes('upper back') || a.includes('rhomboid')) return 'upper back'
  if (a.includes('lat')) return 'lats'
  if (a.includes('back')) return 'back'
  if (a.includes('oblique')) return 'obliques'
  if (a.includes('core') || a === 'abs' || a.includes('abdominal')) return 'core'
  if (a.includes('hip flexor')) return 'hip flexors'
  if (a.includes('adductor') || a.includes('abductor') || a.includes('groin')) return 'adductors'
  if (a.includes('full body') || a === 'whole body') return 'full body'
  if (a.includes('cardio') || a.includes('heart')) return 'cardio'
  return null
}

/** Canonical muscles for a list of impact areas, in order and without duplicates. */
export function canonicalMuscles(areas: readonly string[]): CanonicalMuscle[] {
  const out: CanonicalMuscle[] = []
  for (const area of areas) {
    const muscle = canonicalMuscle(area)
    if (muscle && !out.includes(muscle)) out.push(muscle)
  }
  return out
}

/** Display name for a canonical or free-text area. Unknown text is title-cased. */
export function muscleName(area: string): string {
  const muscle = canonicalMuscle(area)
  if (muscle) return LABELS[muscle]
  const clean = area.trim().replace(/[_-]+/g, ' ')
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Untagged'
}

/** Muscles worked by a set of exercises, primary movers weighted double, most worked first. */
export function muscleLoad(lists: ReadonlyArray<readonly string[]>): Array<{ area: CanonicalMuscle; score: number }> {
  const scores = new Map<CanonicalMuscle, number>()
  for (const areas of lists) {
    canonicalMuscles(areas).forEach((muscle, index) => {
      scores.set(muscle, (scores.get(muscle) ?? 0) + (index === 0 ? 2 : 1))
    })
  }
  return [...scores.entries()]
    .map(([area, score]) => ({ area, score }))
    .sort((a, b) => b.score - a.score || a.area.localeCompare(b.area))
}
