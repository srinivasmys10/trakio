import type { ExerciseType } from '../types'
import type { IconName } from './Icon'

/** Maps exercise type / builder focus ids to the custom outline icon family. */
const EXERCISE_TYPE_ICONS: Record<ExerciseType, IconName> = {
  upper_body: 'workout',
  lower_body: 'running',
  core: 'target',
  cardio: 'running',
  full_body: 'spark',
  flexibility: 'route',
  other: 'flag',
}

const FOCUS_ICONS: Record<string, IconName> = {
  full_body: 'spark',
  upper_body: 'workout',
  lower_body: 'running',
  biceps: 'workout',
  triceps: 'workout',
  chest: 'heart',
  back: 'arrow-left',
  shoulders: 'workout',
  core: 'target',
  cardio: 'running',
  push: 'plus',
  pull: 'swap',
}

export function exerciseTypeIcon(type: string): IconName {
  return EXERCISE_TYPE_ICONS[type as ExerciseType] ?? 'workout'
}

export function focusIcon(id: string): IconName {
  return FOCUS_ICONS[id] ?? 'spark'
}
