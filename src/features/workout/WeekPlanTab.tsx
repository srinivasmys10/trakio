import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import WeekPicker from '../../components/WeekPicker'
import Icon from '../../components/Icon'
import DayWorkout from './DayWorkout'
import { addWeeks, formatDayMonth, formatWeekRange, weekdayToDate } from '../../lib/dates'
import { useAuth } from '../../hooks/useAuth'
import { useRecentlyDone } from '../../hooks/useRecentlyDone'
import { useWeekStrength } from '../../hooks/useWeekStrength'
import {
  WEEKDAYS,
  type DayCompletion, type ExerciseLibraryItem, type NewExerciseLibraryItem, type Weekday, type WorkoutSlot,
} from '../../types'

// The week builder (and the running data it checks against) loads only when opened.
const WeekBuilder = lazy(() => import('./WeekBuilder'))

interface WeekPlanTabProps {
  weekStart:          string
  onWeekStartChange:  (iso: string) => void
  selectedDay?:       Weekday | null
  onSelectDay:        (day: Weekday) => void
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
  onCreateExercise:   (item: NewExerciseLibraryItem) => Promise<ExerciseLibraryItem>
  onRollbackCreatedExercise: (id: number) => Promise<void>
  onToggleCompleted:  (id: number, completed: boolean, weekday: Weekday, weekStart: string) => Promise<void>
  onMarkDayDone:      (weekStart: string, weekday: Weekday, completed: boolean) => Promise<void>
  onRemoveSlot:       (id: number) => Promise<void>
  onCopySlots:        (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:         (weekStart: string, weekday: Weekday) => Promise<void>
  onOpenExercise:     (exercise: ExerciseLibraryItem) => void
}

function WeekPlanTab({
  weekStart, onWeekStartChange, selectedDay: selectedDayParam, onSelectDay, today, slots, dayCompletions, exercises,
  loading, error, saving, onRetry, onAddSlot, onAddSlots, onCreateExercise, onRollbackCreatedExercise, onToggleCompleted,
  onMarkDayDone, onRemoveSlot, onCopySlots, onClearDay, onOpenExercise,
}: WeekPlanTabProps) {
  const { user } = useAuth()
  const {
    sessionsByDay, draftDay, draft: strengthDraft, loading: strengthLoading,
    error: strengthError, discardDraft,
  } = useWeekStrength(weekStart, user?.id ?? null)
  const [showPicker, setShowPicker] = useState(false)
  const [showWeekBuilder, setShowWeekBuilder] = useState(false)
  const [weekNotice, setWeekNotice] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    if (!weekNotice) return
    const t = setTimeout(() => setWeekNotice(null), 3200)
    return () => clearTimeout(t)
  }, [weekNotice])

  const todayWeekStart = today.weekStart
  const todayWeekday = today.weekday
  const recentlyDone = useRecentlyDone(weekdayToDate(todayWeekStart, todayWeekday))

  // Group + sort once per slots change. Both the day rail and the focused day
  // sheet read from this map.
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
  const totalN = slots.length
  const strengthSessionN = WEEKDAYS.reduce((n, d) => n + sessionsByDay[d].length, 0)
  const weekDoneN = doneN + strengthSessionN
  const weekTotalN = totalN + strengthSessionN
  const pct = weekTotalN === 0 ? 0 : Math.round((weekDoneN / weekTotalN) * 100)

  // The selected day is URL-backed so a link from a completed strength
  // session can open its planner day directly. Defaults to today in the
  // current week, otherwise to the first day with a workout or strength entry.
  const defaultDay = (ws: string): Weekday => {
    if (ws === todayWeekStart) return todayWeekday
    return WEEKDAYS.find(d =>
      slotsByDay[d].length > 0 || sessionsByDay[d].length > 0 || draftDay === d,
    ) ?? WEEKDAYS[0]
  }
  const selectedDay: Weekday = selectedDayParam ?? defaultDay(weekStart)
  const busy = loading || strengthLoading

  const changeWeek = useCallback((iso: string) => {
    setShowWeekBuilder(false)
    setWeekNotice(null)
    setShowPicker(false)
    onWeekStartChange(iso)
  }, [onWeekStartChange])

  const chooseDay = useCallback((day: Weekday) => {
    onSelectDay(day)
    setShowWeekBuilder(false)
  }, [onSelectDay])

  const onDayKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, day: Weekday) => {
    const idx = WEEKDAYS.indexOf(day)
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (idx + 1) % WEEKDAYS.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (idx - 1 + WEEKDAYS.length) % WEEKDAYS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = WEEKDAYS.length - 1
    if (next === null) return
    event.preventDefault()
    const nextDay = WEEKDAYS[next]
    chooseDay(nextDay)
    requestAnimationFrame(() => document.getElementById(`week-day-${nextDay}`)?.focus())
  }

  // Stable handlers keep the memoized day sheet from re-rendering when only
  // another day's data changed.
  const dayHandlers = useMemo(() => {
    const result = {} as Record<Weekday, {
      onAdd: (exerciseId: number) => Promise<boolean>
      onBuildDay: (exerciseIds: number[]) => Promise<number>
      onCopy: (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
      onClearDay: () => Promise<void>
      onInspectExercise: (exerciseId: number) => void
      onToggle: (id: number, completed: boolean) => Promise<void>
      onDayToggle: (completed: boolean) => Promise<void>
    }>
    for (const day of WEEKDAYS) {
      result[day] = {
        onAdd: exerciseId => onAddSlot({ weekStart, weekday: day, exerciseId }),
        onBuildDay: async exerciseIds => {
          // The day sheet previews and shuffles the picks; drop any that were added meanwhile.
          const existing = new Set(slotsByDay[day].map(s => s.exercise_id))
          const ids = exerciseIds.filter(id => !existing.has(id))
          if (ids.length === 0) return 0
          const created = await onAddSlots([{ weekday: day, exerciseIds: ids }])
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
    weekStart, onAddSlot, onAddSlots, onCopySlots, onClearDay,
    exercises, onOpenExercise, onToggleCompleted, onMarkDayDone, slotsByDay,
  ])

  const existingByDay = useMemo(() => {
    const map: Partial<Record<Weekday, number[]>> = {}
    for (const d of WEEKDAYS) map[d] = slotsByDay[d].map(s => s.exercise_id)
    return map
  }, [slotsByDay])

  const handleAddWeek = async (entries: Array<{ weekday: Weekday; exerciseIds: number[] }>) => {
    const created = await onAddSlots(entries)
    if (created.length === 0) throw new Error('Another change is still saving. Please try again.')
    setWeekNotice({
      text: `Added ${created.length} exercise${created.length !== 1 ? 's' : ''} to ${entries.length} day${entries.length !== 1 ? 's' : ''}`,
    })
    return created.length
  }

  const selectedHandlers = dayHandlers[selectedDay]
  const isCurrentWeek = weekStart === todayWeekStart

  return (
    <div className="week-board">
      <aside className="week-rail" aria-label="Week navigation">
        <div className="week-nav">
          <button
            type="button"
            onClick={() => changeWeek(addWeeks(weekStart, -1))}
            aria-label="Previous week"
            className="week-nav-btn"
          ><Icon name="chevron-left" size={20} /></button>

          <div className="week-nav__center">
            <button
              type="button"
              onClick={() => setShowPicker(v => !v)}
              aria-haspopup="dialog"
              aria-expanded={showPicker}
              className="week-range-btn"
            >
              <span className="display week-range-label">
                {formatWeekRange(weekStart)}
                <span aria-hidden="true" className="week-range-caret">
                  <Icon name={showPicker ? 'chevron-up' : 'chevron-down'} size={16} />
                </span>
              </span>
            </button>
            {showPicker && (
              <WeekPicker
                value={weekStart}
                onChange={iso => changeWeek(iso)}
                onClose={() => setShowPicker(false)}
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => changeWeek(addWeeks(weekStart, 1))}
            aria-label="Next week"
            className="week-nav-btn"
          ><Icon name="chevron-right" size={20} /></button>
        </div>

        {!isCurrentWeek && (
          <button type="button" className="week-today-btn" onClick={() => changeWeek(todayWeekStart)}>
            <Icon name="calendar" size={15} /> Jump to this week
          </button>
        )}

        <div className="week-summary">
          <div className="week-summary__figure" aria-hidden="true">
            <span className="week-summary__num">{weekDoneN}</span><span className="week-summary__total">/{weekTotalN}</span>
          </div>
          <div className="week-summary__body">
            <div className="week-summary__label">
              {weekTotalN === 0 ? 'No workouts planned yet' : `${pct}% of this week done`}
            </div>
            <div
              className="week-summary__track"
              role="progressbar"
              aria-label="Week progress"
              aria-valuemin={0}
              aria-valuemax={Math.max(weekTotalN, 1)}
              aria-valuenow={weekDoneN}
            >
              <div className="week-summary__fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>

        {busy ? (
          <div role="status" aria-live="polite" className="week-loading">Loading your week…</div>
        ) : (
          <div className="week-days" role="tablist" aria-label="Days in this week">
            {WEEKDAYS.map(d => {
              const daySlots = slotsByDay[d]
              const daySessions = sessionsByDay[d]
              const dayDraft = draftDay === d ? strengthDraft : null
              const strengthDone = daySessions.length > 0
              const hasStrength = strengthDone || dayDraft !== null
              const total = daySlots.length
              const dn = daySlots.filter(x => x.completed).length
              const isSelected = d === selectedDay
              const isToday = isCurrentWeek && d === todayWeekday
              const complete = (total > 0 && (doneDays.has(d) || dn === total)) || strengthDone
              const planAreas = [...new Set(daySlots.flatMap(s => s.exercise.impact_areas ?? []))]
              const strengthNames = [...new Set(daySessions.flatMap(s => s.exercises.map(e => e.exerciseName)))]
              const areas = planAreas.length > 0
                ? `${planAreas.slice(0, 4).join(' · ')}${strengthDone ? ' · Strength' : dayDraft ? ' · Draft' : ''}`
                : strengthNames.length > 0
                  ? strengthNames.slice(0, 4).join(' · ')
                  : dayDraft ? 'Strength in progress' : ''
              const stateClass = !hasStrength && total === 0
                ? 'is-rest'
                : complete
                  ? 'is-done'
                  : dn > 0 ? 'is-partial' : 'is-open'
              const classes = [
                'week-day',
                stateClass,
                isSelected ? 'is-selected' : '',
                isToday ? 'is-today' : '',
              ].filter(Boolean).join(' ')
              const dayStatus = total === 0
                ? hasStrength ? (strengthDone ? 'strength workout logged' : 'strength workout in progress') : 'rest day'
                : `${dn} of ${total} done${strengthDone && dn < total ? ', strength workout logged' : ''}`
              const ratio = total === 0
                ? (strengthDone ? 'Strength' : dayDraft ? 'Draft' : 'Rest')
                : strengthDone && dn < total ? 'Done' : `${dn}/${total}`

              return (
                <button
                  key={d}
                  id={`week-day-${d}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls="week-day-panel"
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => chooseDay(d)}
                  onKeyDown={event => onDayKeyDown(event, d)}
                  className={classes}
                  aria-label={`${d}, ${formatDayMonth(weekdayToDate(weekStart, d))}: ${dayStatus}${isToday ? ', today' : ''}`}
                >
                  <span className="week-day__state" aria-hidden="true" />
                  <span className="week-day__main">
                    <span className="week-day__line">
                      <span className="week-day__name week-day__name--full">{d}</span>
                      <span className="week-day__name week-day__name--short">{d.slice(0, 3)}</span>
                      {isToday && <span className="week-day__today">Today</span>}
                    </span>
                    <span className="week-day__date">{formatDayMonth(weekdayToDate(weekStart, d))}</span>
                    <span className="week-day__areas">{areas || 'Rest day'}</span>
                  </span>
                  <span className="week-day__ratio">{ratio}</span>
                  <span className="week-day__chev" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>
                </button>
              )
            })}
          </div>
        )}

        <div className="week-rail__actions">
          <button
            type="button"
            onClick={() => { setShowWeekBuilder(v => !v); setWeekNotice(null) }}
            aria-expanded={showWeekBuilder}
            className={showWeekBuilder ? 'week-build-btn is-open' : 'week-build-btn'}
          >
            <Icon name="spark" size={17} /> {showWeekBuilder ? 'Close week builder' : 'Build my week'}
          </button>
        </div>
      </aside>

      <section
        id="week-day-panel"
        role="tabpanel"
        aria-labelledby={showWeekBuilder ? undefined : `week-day-${selectedDay}`}
        aria-label={showWeekBuilder ? 'Build my week' : undefined}
        className="day-panel"
      >
        {busy && (
          <div role="status" aria-live="polite" className="week-loading week-loading--panel">
            Loading…
          </div>
        )}

        {!busy && error && (
          <div role="alert" className="week-error">
            <span className="week-error__text"><Icon name="alert" size={16} /> {error}</span>
            <button type="button" onClick={onRetry} className="week-retry-btn">Retry</button>
          </div>
        )}

        {!busy && !error && (
          <>
            {strengthError && (
              <div role="alert" className="day-notice day-notice--error">
                <Icon name="alert" size={15} /> {strengthError}
              </div>
            )}
            {weekNotice && (
              <div
                role={weekNotice.error ? 'alert' : 'status'}
                className={weekNotice.error ? 'day-notice day-notice--error' : 'day-notice'}
              >
                {weekNotice.error ? <Icon name="alert" size={15} /> : <span className="check-mark" aria-hidden="true" />} {weekNotice.text}
              </div>
            )}

            {showWeekBuilder ? (
              <Suspense fallback={<div className="builder-card builder-card--week" role="status">Loading the week builder…</div>}>
                <WeekBuilder
                  key={weekStart}
                  exercises={exercises}
                  existingByDay={existingByDay}
                  weekStart={weekStart}
                  today={weekdayToDate(todayWeekStart, todayWeekday)}
                  saving={saving}
                  onAdd={handleAddWeek}
                  onClose={() => setShowWeekBuilder(false)}
                />
              </Suspense>
            ) : (
              <DayWorkout
                key={selectedDay}
                day={selectedDay}
                slots={slotsByDay[selectedDay]}
                strengthSessions={sessionsByDay[selectedDay]}
                strengthDraft={draftDay === selectedDay ? strengthDraft : null}
                exercises={exercises}
                saving={saving}
                weekStart={weekStart}
                dayDone={doneDays.has(selectedDay) || sessionsByDay[selectedDay].length > 0}
                isToday={isCurrentWeek && todayWeekday === selectedDay}
                today={today}
                recentlyDone={recentlyDone}
                onDiscardStrengthDraft={discardDraft}
                onCopy={selectedHandlers.onCopy}
                onClearDay={selectedHandlers.onClearDay}
                onAdd={selectedHandlers.onAdd}
                onBuildDay={selectedHandlers.onBuildDay}
                onCreateExercise={onCreateExercise}
                onRollbackCreatedExercise={onRollbackCreatedExercise}
                onRemove={onRemoveSlot}
                onInspectExercise={selectedHandlers.onInspectExercise}
                onToggle={selectedHandlers.onToggle}
                onDayToggle={selectedHandlers.onDayToggle}
              />
            )}
          </>
        )}
      </section>
    </div>
  )
}

export default memo(WeekPlanTab)
