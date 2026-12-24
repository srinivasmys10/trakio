import { useMemo, useState } from 'react'
import {
  planEndDate, resolveStart, startBounds, startOptions,
  type RunningPlanTemplate, type StartChoice, type StartMode,
} from '../../data/runningPlans'

/**
 * State for the "choose a date" part of starting a plan, shared by the standard
 * Running page and the modes so both apply the same rules.
 */
export function useStartChooser(template: RunningPlanTemplate, today: string) {
  const { nextWeek } = startOptions(today)
  const [mode, setModeRaw] = useState<StartMode>('start')
  const [value, setValue] = useState(nextWeek)

  const setMode = (next: StartMode) => {
    setModeRaw(next)
    // Keep the same plan dates when switching: show next week's start or its matching end.
    setValue(next === 'start' ? nextWeek : planEndDate(template, nextWeek))
  }

  const limits = useMemo(() => {
    const { earliest, latest } = startBounds(today)
    if (mode === 'start') return { min: earliest, max: latest }
    const firstEnd = planEndDate(template, earliest)
    return { min: firstEnd > today ? firstEnd : today, max: planEndDate(template, latest) }
  }, [mode, template, today])

  const choice: StartChoice = useMemo(() => resolveStart(template, mode, value, today), [template, mode, value, today])

  return {
    mode,
    setMode,
    value,
    setValue,
    choice,
    min: limits.min,
    max: limits.max,
    /** Label for the date field. */
    label: mode === 'start' ? 'Week 1 starts' : template.hasRace ? 'Race day' : 'Finish by',
    endLabel: template.hasRace ? 'Race day' : 'Last day',
  }
}
