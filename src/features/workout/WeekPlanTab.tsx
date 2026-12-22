import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import WeekPicker from '../../components/WeekPicker'
import DayWorkout from './DayWorkout'
import ExerciseCountPicker from './ExerciseCountPicker'
import FocusPicker from './FocusPicker'
import { addWeeks, formatWeekRange } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { buildFocusLabel, buildWorkout, type BuildFocusId } from '../../lib/workoutBuilder'
import {
  WEEKDAYS,
  type DayCompletion, type ExerciseLibraryItem, type Weekday, type WorkoutSlot,
} from '../../types'

interface WeekPlanTabProps {
  weekStart:          string
  onWeekStartChange:  (iso: string) => void
  today:              { weekStart: string; weekday: Weekday }
  slots:              WorkoutSlot[]
  dayCompletions:     DayCompletion[]
  exercises:          ExerciseLibraryItem[]
  loading:            boolean
  error:              string | null
  saving:             boolean
  onRetry:            () => void
  onAddSlot:          (params: { weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string }) => Promise<boolean>
  onAddSlots:         (days: Array<{ weekday: Weekday; exerciseIds: number[] }>) => Promise<WorkoutSlot[]>
  onToggleCompleted:  (id: number, completed: boolean, weekday: Weekday, weekStart: string) => Promise<void>
  onMarkDayDone:      (weekStart: string, weekday: Weekday, completed: boolean) => Promise<void>
  onRemoveSlot:       (id: number) => Promise<void>
  onCopySlots:        (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:         (weekStart: string, weekday: Weekday) => Promise<void>
  onOpenExercise:     (exercise: ExerciseLibraryItem) => void
}

function WeekPlanTab({
  weekStart, onWeekStartChange, today, slots, dayCompletions, exercises,
  loading, error, saving, onRetry, onAddSlot, onAddSlots, onToggleCompleted,
  onMarkDayDone, onRemoveSlot, onCopySlots, onClearDay, onOpenExercise,
}: WeekPlanTabProps) {
  const [showPicker, setShowPicker] = useState(false)
  const [showWeekBuilder, setShowWeekBuilder] = useState(false)
  const [weekBuilderCount, setWeekBuilderCount] = useState(4)
  const [weekBuilderDays, setWeekBuilderDays] = useState<Set<Weekday>>(
    () => new Set<Weekday>(['Monday', 'Wednesday', 'Friday']),
  )
  const [weekNotice, setWeekNotice] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    if (!weekNotice) return
    const t = setTimeout(() => setWeekNotice(null), 3200)
    return () => clearTimeout(t)
  }, [weekNotice])

  // Which days are expanded. Default: today (if viewing the current week), else all collapsed.
  const todayWeekStart = today.weekStart
  const todayWeekday = today.weekday
  const defaultExpanded = useCallback((ws: string): Set<Weekday> =>
    ws === todayWeekStart ? new Set<Weekday>([todayWeekday]) : new Set<Weekday>(),
  [todayWeekStart, todayWeekday])
  // Overrides are tied to the week they were made in; changing week falls back to the default
  const [expandState, setExpandState] = useState<{ week: string; days: Set<Weekday> } | null>(null)
  const expandedDays = expandState && expandState.week === weekStart ? expandState.days : defaultExpanded(weekStart)
  const setExpandedDays = useCallback((days: Set<Weekday>) => setExpandState({ week: weekStart, days }), [weekStart])
  const toggleDay = useCallback((d: Weekday) => {
    setExpandState(prev => {
      const current = prev && prev.week === weekStart ? prev.days : defaultExpanded(weekStart)
      const n = new Set(current)
      if (n.has(d)) n.delete(d)
      else n.add(d)
      return { week: weekStart, days: n }
    })
  }, [weekStart, defaultExpanded])
  const allExpanded = expandedDays.size === WEEKDAYS.length

  // Group + sort once per slots change instead of running filter+sort on every
  // render (the dashboard bars and all seven day cards each need these).
  const slotsByDay = useMemo(() => {
    const map = {} as Record<Weekday, WorkoutSlot[]>
    for (const d of WEEKDAYS) map[d] = []
    for (const s of slots) map[s.weekday]?.push(s)
    for (const d of WEEKDAYS) map[d].sort((a, b) => a.sort_order - b.sort_order)
    return map
  }, [slots])
  const doneDays = useMemo(() => {
    const set = new Set<Weekday>()
    for (const d of dayCompletions) {
      if (d.week_start === weekStart && d.completed) set.add(d.weekday)
    }
    return set
  }, [dayCompletions, weekStart])
  const doneN = slots.reduce((n, x) => n + (x.completed ? 1 : 0), 0)
  const maxN  = Math.max(1, ...WEEKDAYS.map(d => slotsByDay[d].length))

  // Stable per-day callbacks keep memoized DayWorkout cards from re-rendering
  // when only another day's data changed.
  const dayHandlers = useMemo(() => {
    const result = {} as Record<Weekday, {
      onToggleExpand: () => void
      onAdd: (exerciseId: number) => Promise<boolean>
      onBuildDay: (focus: BuildFocusId, count: number) => Promise<number>
      onCopy: (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
      onClearDay: () => Promise<void>
      onInspectExercise: (exerciseId: number) => void
      onToggle: (id: number, completed: boolean) => Promise<void>
      onDayToggle: (completed: boolean) => Promise<void>
    }>
    for (const day of WEEKDAYS) {
      result[day] = {
        onToggleExpand: () => toggleDay(day),
        onAdd: exerciseId => onAddSlot({ weekStart, weekday: day, exerciseId }),
        onBuildDay: async (focus, count) => {
          const existingIds = slotsByDay[day].map(s => s.exercise_id)
          const picked = buildWorkout(exercises, focus, { existingIds, limit: count })
          if (picked.length === 0) return 0
          const created = await onAddSlots([{ weekday: day, exerciseIds: picked.map(p => p.id) }])
          if (created.length === 0) throw new Error('Another change is still saving. Please try again.')
          return created.length
        },
        onCopy: onCopySlots,
        onClearDay: () => onClearDay(weekStart, day),
        onInspectExercise: id => {
          const ex = exercises.find(e => e.id === id)
          if (ex) onOpenExercise(ex)
        },
        onToggle: (id, completed) => onToggleCompleted(id, completed, day, weekStart),
        onDayToggle: completed => onMarkDayDone(weekStart, day, completed),
      }
    }
    return result
  }, [
    toggleDay, weekStart, onAddSlot, onAddSlots, onCopySlots, onClearDay,
    exercises, onOpenExercise, onToggleCompleted, onMarkDayDone, slotsByDay,
  ])

  const toggleBuilderDay = useCallback((day: Weekday) => {
    setWeekBuilderDays(prev => {
      const next = new Set(prev)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })
  }, [])

  const handleBuildWeek = async (focus: BuildFocusId) => {
    if (weekBuilderDays.size === 0) {
      setWeekNotice({ text: 'Select at least one day to build.', error: true })
      return
    }
    const usage = new Map<number, number>()
    const plan: Array<{ weekday: Weekday; exerciseIds: number[] }> = []
    for (const day of WEEKDAYS) {
      if (!weekBuilderDays.has(day)) continue
      const existingIds = slotsByDay[day].map(s => s.exercise_id)
      const picked = buildWorkout(exercises, focus, {
        existingIds, usage, limit: weekBuilderCount,
      })
      if (picked.length === 0) continue
      for (const ex of picked) usage.set(ex.id, (usage.get(ex.id) ?? 0) + 1)
      plan.push({ weekday: day, exerciseIds: picked.map(ex => ex.id) })
    }
    const plannedTotal = plan.reduce((n, entry) => n + entry.exerciseIds.length, 0)
    if (plannedTotal === 0) {
      setWeekNotice({ text: `No new exercises found for ${buildFocusLabel(focus)}`, error: true })
      return
    }
    try {
      const created = await onAddSlots(plan)
      if (created.length === 0) throw new Error('Another change is still saving. Please try again.')
      setShowWeekBuilder(false)
      setWeekNotice({
        text: `Added ${created.length} exercise${created.length !== 1 ? 's' : ''} to ${plan.length} day${plan.length !== 1 ? 's' : ''} for ${buildFocusLabel(focus)}`,
      })
    } catch (e: unknown) {
      setWeekNotice({ text: toErrorMessage(e, 'Could not build your week'), error: true })
    }
  }

  return (
    <>
      {/* Week navigation */}
      <div className="week-nav">
        <button
          type="button"
          onClick={() => onWeekStartChange(addWeeks(weekStart, -1))}
          aria-label="Previous week"
          className="week-nav-btn"
        >←</button>

        <div className="week-nav-center">
          <button
            type="button"
            onClick={() => setShowPicker(v => !v)}
            aria-haspopup="dialog"
            aria-expanded={showPicker}
            className="week-range-btn"
          >
            <span className="display week-range-label">
              {formatWeekRange(weekStart)}
              <span aria-hidden="true" className="week-range-caret">{showPicker ? '▲' : '▼'}</span>
            </span>
          </button>
          {showPicker && (
            <WeekPicker
              value={weekStart}
              onChange={iso => onWeekStartChange(iso)}
              onClose={() => setShowPicker(false)}
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => onWeekStartChange(addWeeks(weekStart, 1))}
          aria-label="Next week"
          className="week-nav-btn"
        >→</button>
      </div>

      {loading && (
        <div role="status" aria-live="polite" className="week-loading">
          Loading…
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="week-error">
          <span>⚠ {error}</span>
          <button type="button" onClick={onRetry} className="week-retry-btn">Retry</button>
        </div>
      )}

      {!loading && !error && (
        <>
          {/* Week progress — dashboard card with capsule bars */}
          <div className="week-dashboard">
            <div className="week-dash-row">
              <div>
                <h2 className="display week-dash-title">Week progress</h2>
                <div className="display week-dash-count">
                  <span className="week-dash-count-done">{doneN}</span><span className="week-dash-count-total">/{slots.length}</span>
                </div>
              </div>
              <div className="week-legend">
                <span><span aria-hidden="true" className="week-legend-dot week-legend-dot--green" />Done</span>
                <span><span aria-hidden="true" className="week-legend-dot week-legend-dot--amber" />To do</span>
              </div>
            </div>
            <div className="week-bars">
              {WEEKDAYS.map(d => {
                const daySlots = slotsByDay[d]
                const total = daySlots.length
                const dn    = daySlots.filter(x => x.completed).length
                const h     = total === 0 ? 14 : 28 + (total / maxN) * 56
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExpandedDays(new Set<Weekday>([d]))}
                    aria-label={`${d}: ${dn} of ${total} done. Show ${d}`}
                    className="week-bar-btn"
                  >
                    <span aria-hidden="true" className={total === 0 ? 'week-bar-track week-bar-track--empty' : 'week-bar-track'} style={{ height: h }}>
                      {total > 0 && <span className="week-bar-fill" style={{ height: `${(dn / total) * 100}%` }} />}
                    </span>
                  </button>
                )
              })}
            </div>
            <div aria-hidden="true" className="week-labels">
              {WEEKDAYS.map(d => {
                const isT = today.weekStart === weekStart && today.weekday === d
                return (
                  <div key={d} className={isT ? 'week-label week-label--today' : 'week-label'}>{d.slice(0, 1)}</div>
                )
              })}
            </div>
          </div>

          <div className="week-tools">
            <button
              type="button"
              onClick={() => { setShowWeekBuilder(v => !v); setWeekNotice(null) }}
              aria-expanded={showWeekBuilder}
              className="week-build-btn"
            >
              <span aria-hidden="true" className="emoji">✨</span> Build my week
            </button>
            <button
              type="button"
              onClick={() => setExpandedDays(allExpanded ? new Set() : new Set<Weekday>(WEEKDAYS))}
              className="week-expand-btn"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          </div>

          {showWeekBuilder && (
            <div className="builder-card builder-card--week">
              <div className="builder-card-title">
                <span aria-hidden="true" className="emoji">✨</span> Build my week
              </div>
              <p className="builder-card-hint">
                Choose days, how many exercises per day and a focus; matching exercises are added with variety across the week.
              </p>
              <div className="builder-label">Days</div>
              <div role="group" aria-label="Days to build" className="builder-day-grid">
                {WEEKDAYS.map(d => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={weekBuilderDays.has(d)}
                    aria-label={d}
                    onClick={() => toggleBuilderDay(d)}
                    className={weekBuilderDays.has(d) ? 'builder-day-btn builder-day-btn--active' : 'builder-day-btn'}
                  >
                    {d.slice(0, 3)}
                  </button>
                ))}
              </div>
              <ExerciseCountPicker
                idPrefix="week-builder"
                value={weekBuilderCount}
                onChange={setWeekBuilderCount}
                disabled={saving}
                label="How many exercises per day?"
              />
              <div className="builder-label">Focus</div>
              <FocusPicker onPick={focus => void handleBuildWeek(focus)} disabled={saving} />
              <button
                type="button"
                onClick={() => setShowWeekBuilder(false)}
                className="picker-cancel"
              >
                Cancel
              </button>
            </div>
          )}

          {weekNotice && (
            <div
              role={weekNotice.error ? 'alert' : 'status'}
              className={weekNotice.error ? 'day-notice day-notice--error' : 'day-notice'}
            >
              {weekNotice.error ? '⚠ ' : <><span className="check-mark" aria-hidden="true" /> </>}{weekNotice.text}
            </div>
          )}

          {WEEKDAYS.map(day => {
            const handlers = dayHandlers[day]
            return (
              <DayWorkout
                key={day}
                day={day}
                slots={slotsByDay[day]}
                exercises={exercises}
                saving={saving}
                weekStart={weekStart}
                dayDone={doneDays.has(day)}
                isToday={todayWeekStart === weekStart && todayWeekday === day}
                expanded={expandedDays.has(day)}
                today={today}
                onToggleExpand={handlers.onToggleExpand}
                onCopy={handlers.onCopy}
                onClearDay={handlers.onClearDay}
                onAdd={handlers.onAdd}
                onBuildDay={handlers.onBuildDay}
                onRemove={onRemoveSlot}
                onInspectExercise={handlers.onInspectExercise}
                onToggle={handlers.onToggle}
                onDayToggle={handlers.onDayToggle}
              />
            )
          })}
        </>
      )}
    </>
  )
}

export default memo(WeekPlanTab)
