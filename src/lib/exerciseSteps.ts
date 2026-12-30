import type { ExerciseLibraryItem } from '../types'

/**
 * Turns an exercise description into numbered "how to do it" steps: one per line
 * (list markers stripped), otherwise one per sentence. Falls back to the dose.
 */
export function parseSteps(exercise: Pick<ExerciseLibraryItem, 'description' | 'default_sets' | 'default_reps'> & { instructions?: string[] }): string[] {
  const structured = (exercise.instructions ?? []).map(step => step.trim()).filter(Boolean)
  if (structured.length > 0) return structured
  const raw = exercise.description.trim()
  if (!raw) {
    const sets = exercise.default_sets
    return [`Complete ${sets} set${sets === 1 ? '' : 's'} of ${exercise.default_reps} reps.`]
  }

  const lines = raw
    .split(/\n+/)
    .map(line => line.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '').trim())
    .filter(Boolean)

  if (lines.length > 1) return lines

  const sentences = raw
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean)

  return sentences.length > 1 ? sentences : [raw]
}
