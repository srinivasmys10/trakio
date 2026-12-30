import type { WorkoutTemplate } from '../types'

// ─── Built-in workout templates (Phase 2E) ───────────────────────────────────
// Original, code-owned starting points. Each template lists generic exercise
// names with optional aliases; expanding a template matches them against the
// user's own exercise library (name or alias) and reports anything unmatched
// instead of creating exercises automatically. No starter catalogue content is
// bundled here — catalogue provenance is tracked separately (Phase 1C-ii).

export const STRENGTH_TEMPLATES: readonly WorkoutTemplate[] = [
  {
    id: 'builtin-full-body-foundations',
    name: 'Full Body Foundations',
    description: 'Three big movement patterns with a simple set and rep target. A good default when starting out.',
    focus: 'Full body · beginner',
    exercises: [
      { name: 'Back Squat', aliases: ['Squat', 'Barbell Squat'], sets: 3, reps: 8, restSec: 120 },
      { name: 'Bench Press', aliases: ['Barbell Bench Press'], sets: 3, reps: 8, restSec: 120 },
      { name: 'Bent-Over Row', aliases: ['Barbell Row', 'Bent Over Row'], sets: 3, reps: 8, restSec: 90 },
      { name: 'Plank', aliases: ['Plank Hold'], sets: 3, reps: 1, restSec: 60, notes: 'Hold for 30–60 seconds.' },
    ],
  },
  {
    id: 'builtin-upper-push',
    name: 'Upper Body Push',
    description: 'Horizontal and vertical pressing plus triceps and shoulders.',
    focus: 'Upper body · push',
    exercises: [
      { name: 'Bench Press', aliases: ['Barbell Bench Press'], sets: 4, reps: 6, restSec: 150 },
      { name: 'Overhead Press', aliases: ['Standing Overhead Press', 'Military Press'], sets: 3, reps: 8, restSec: 120 },
      { name: 'Incline Dumbbell Press', aliases: ['Incline Bench Press'], sets: 3, reps: 10, restSec: 90 },
      { name: 'Lateral Raise', aliases: ['Dumbbell Lateral Raise', 'Side Raise'], sets: 3, reps: 12, restSec: 60 },
      { name: 'Triceps Pushdown', aliases: ['Cable Pushdown', 'Tricep Pushdown'], sets: 3, reps: 12, restSec: 60 },
    ],
  },
  {
    id: 'builtin-upper-pull',
    name: 'Upper Body Pull',
    description: 'Vertical and horizontal pulling with rear shoulders and biceps.',
    focus: 'Upper body · pull',
    exercises: [
      { name: 'Deadlift', aliases: ['Conventional Deadlift'], sets: 3, reps: 5, restSec: 180 },
      { name: 'Pull-Up', aliases: ['Pull Up', 'Pullup'], sets: 3, reps: 8, restSec: 120 },
      { name: 'Seated Cable Row', aliases: ['Cable Row', 'Seated Row'], sets: 3, reps: 10, restSec: 90 },
      { name: 'Face Pull', aliases: ['Cable Face Pull'], sets: 3, reps: 15, restSec: 60 },
      { name: 'Biceps Curl', aliases: ['Dumbbell Curl', 'Barbell Curl'], sets: 3, reps: 12, restSec: 60 },
    ],
  },
  {
    id: 'builtin-lower-body-strength',
    name: 'Lower Body Strength',
    description: 'Squat and hinge patterns with single-leg and calf work.',
    focus: 'Lower body · strength',
    exercises: [
      { name: 'Back Squat', aliases: ['Squat', 'Barbell Squat'], sets: 4, reps: 5, restSec: 180 },
      { name: 'Romanian Deadlift', aliases: ['RDL', 'Stiff-Leg Deadlift'], sets: 3, reps: 8, restSec: 120 },
      { name: 'Leg Press', sets: 3, reps: 10, restSec: 120 },
      { name: 'Dumbbell Lunge', aliases: ['Walking Lunge', 'Lunge'], sets: 3, reps: 10, restSec: 90 },
      { name: 'Calf Raise', aliases: ['Standing Calf Raise'], sets: 3, reps: 15, restSec: 60 },
    ],
  },
  {
    id: 'builtin-quick-full-body',
    name: 'Quick Full Body',
    description: 'A short session for busy days: three compound lifts and a core finisher.',
    focus: 'Full body · short',
    exercises: [
      { name: 'Back Squat', aliases: ['Squat', 'Barbell Squat'], sets: 2, reps: 8, restSec: 120 },
      { name: 'Bench Press', aliases: ['Barbell Bench Press'], sets: 2, reps: 8, restSec: 120 },
      { name: 'Bent-Over Row', aliases: ['Barbell Row', 'Bent Over Row'], sets: 2, reps: 10, restSec: 90 },
      { name: 'Plank', aliases: ['Plank Hold'], sets: 2, reps: 1, restSec: 45, notes: 'Hold for 30–60 seconds.' },
    ],
  },
]

export function getStrengthTemplate(id: string): WorkoutTemplate | null {
  return STRENGTH_TEMPLATES.find(template => template.id === id) ?? null
}
