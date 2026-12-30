import { memo, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AreaHeader from './AreaHeader'
import ExerciseCountPicker from './ExerciseCountPicker'
import FocusPicker from './FocusPicker'
import ExerciseScanPanel, { type ExerciseScanResult } from '../../components/ExerciseScanPanel'
import Icon from '../../components/Icon'
import { exerciseTypeIcon } from '../../components/iconMap'
import VirtualList from '../../components/VirtualList'
import { groupByArea } from './groupByArea'
import { formatDayMonth, weekdayToDate } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { buildFocusLabel, buildWorkout, daysAgo, newBuildSeed, type BuildFocusId } from '../../lib/workoutBuilder'
import { exerciseAliases, exerciseEquipment, exerciseMuscles } from '../../lib/exerciseMetadata'
import {
  WEEKDAYS, exerciseTypeInfo,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type Weekday, type WorkoutSlot,
} from '../../types'

type PickerRow =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'item'; key: string; ex: ExerciseLibraryItem }

const PICKER_HEADER_HEIGHT = 42
const PICKER_ITEM_HEIGHT = 58
const pickerRowHeight = (row: PickerRow) => (row.kind === 'header' ? PICKER_HEADER_HEIGHT : PICKER_ITEM_HEIGHT)

interface DayWorkoutProps {
  day:               Weekday
  slots:             WorkoutSlot[]
  exercises:         ExerciseLibraryItem[]
  saving:            boolean
  weekStart:         string
  dayDone:           boolean
  isToday:           boolean
  expanded:          boolean
  today:             { weekStart: string; weekday: Weekday }
  onToggleExpand:    () => void
  onAdd:             (exerciseId: number) => Promise<boolean>
  /** Adds the previewed exercises to this day; resolves to how many were added. */
  onBuildDay:        (exerciseIds: number[]) => Promise<number>
  /** Creates a new library exercise while confirming a scanned list. */
  onCreateExercise:  (item: NewExerciseLibraryItem) => Promise<ExerciseLibraryItem>
  /** Removes a newly created exercise if adding a scanned batch fails. */
  onRollbackCreatedExercise: (exerciseId: number) => Promise<void>
  /** Exercise id → date last done, for exercises done in the last week. */
  recentlyDone:      ReadonlyMap<number, string>
  onRemove:          (id: number) => Promise<void>
  onToggle:          (id: number, completed: boolean) => Promise<void>
  onDayToggle:       (completed: boolean) => Promise<void>
  onCopy:            (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:        () => Promise<void>
  onInspectExercise: (exerciseId: number) => void
}

function DayWorkout({
  day, slots, exercises, saving, weekStart, dayDone, isToday, expanded, today, recentlyDone,
  onToggleExpand, onAdd, onBuildDay, onCreateExercise, onRollbackCreatedExercise, onRemove, onToggle, onDayToggle, onCopy,
  onClearDay, onInspectExercise,
}: DayWorkoutProps) {
  const [showPicker, setShowPicker] = useState(false)
  const [showBuilder, setShowBuilder] = useState(false)
  const [builderView, setBuilderView] = useState<'focus' | 'scan'>('focus')
  const [builderCount, setBuilderCount] = useState(4)
  const [builderFocus, setBuilderFocus] = useState<BuildFocusId | null>(null)
  const [builderSeed, setBuilderSeed] = useState(0)
  const [searchQ,    setSearchQ]    = useState('')
  const [selectedRaw, setSelected]  = useState<Set<number>>(new Set())
  const [notice,     setNotice]     = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 2800)
    return () => clearTimeout(t)
  }, [notice])

  // Filtering/grouping the whole library only matters while the picker is
  // open. Previously every day ran this for all ~200 exercises on every
  // parent render, even collapsed days with the picker closed.
  const pickerQuery = showPicker ? searchQ.trim().toLowerCase() : ''
  const pickerRows = useMemo<PickerRow[]>(() => {
    if (!showPicker) return []
    const filtered = exercises.filter(ex =>
      !pickerQuery ||
      ex.name.toLowerCase().includes(pickerQuery) ||
      ex.exercise_type.includes(pickerQuery) ||
      (ex.impact_areas ?? []).some(a => a.toLowerCase().includes(pickerQuery)) ||
      exerciseMuscles(ex).some(a => a.toLowerCase().includes(pickerQuery)) ||
      exerciseEquipment(ex).some(a => a.toLowerCase().includes(pickerQuery)) ||
      exerciseAliases(ex).some(a => a.toLowerCase().includes(pickerQuery))
    )
    const rows: PickerRow[] = []
    for (const group of groupByArea(filtered, ex => ex)) {
      rows.push({ kind: 'header', key: `h:${group.key || 'untagged'}`, label: group.label, count: group.items.length })
      for (const ex of group.items) rows.push({ kind: 'item', key: `e:${ex.id}`, ex })
    }
    return rows
  }, [showPicker, exercises, pickerQuery])

  const slotGroups = useMemo(() => groupByArea(slots, sl => sl.exercise), [slots])
  const existingIds = useMemo(() => slots.map(slot => slot.exercise_id), [slots])

  // Only count selections for slots that still exist (removed / cleared ones drop out)
  const selected = useMemo(() => {
    if (selectedRaw.size === 0) return selectedRaw
    const liveIds = new Set(slots.map(s => s.id))
    return new Set([...selectedRaw].filter(id => liveIds.has(id)))
  }, [selectedRaw, slots])
  const completedCount = slots.filter(s => s.completed).length
  const selCount       = selected.size
  const isTodayTarget  = today.weekStart === weekStart && today.weekday === day
  const dayDateLabel   = formatDayMonth(weekdayToDate(weekStart, day))

  const toggleSelect = (id: number) =>
    setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const doCopy = async (targetWeekStart: string, targetWeekday: Weekday, label: string) => {
    const ids = [...selected]
    try {
      const n = await onCopy(ids, targetWeekStart, targetWeekday)
      setNotice({ text: `Copied ${n} exercise${n !== 1 ? 's' : ''} to ${label}` })
      setSelected(new Set())
    } catch (e: unknown) {
      setNotice({ text: toErrorMessage(e, 'Copy failed'), error: true })
    }
  }

  const doClear = async () => {
    // No confirm: clearing shows a notification with Undo.
    try {
      await onClearDay()
      setSelected(new Set())
    } catch (e: unknown) {
      setNotice({ text: toErrorMessage(e, 'Delete failed'), error: true })
    }
  }

  const handleToggle = (id: number, completed: boolean) => {
    void onToggle(id, completed).catch(e => setNotice({ text: toErrorMessage(e, 'Could not update exercise'), error: true }))
  }

  const handleDayToggle = () => {
    void onDayToggle(!dayDone).catch(e => setNotice({ text: toErrorMessage(e, 'Could not update day'), error: true }))
  }

  const handleRemove = (id: number) => {
    void onRemove(id).catch(e => setNotice({ text: toErrorMessage(e, 'Could not remove exercise'), error: true }))
  }

  const handleAdd = async (exerciseId: number) => {
    try {
      const added = await onAdd(exerciseId)
      if (!added) throw new Error('Another change is still saving. Please try again.')
      setShowPicker(false)
      setSearchQ('')
    } catch (e: unknown) {
      setNotice({ text: toErrorMessage(e, 'Could not add exercise'), error: true })
    }
  }

  const todayISO = weekdayToDate(today.weekStart, today.weekday)
  // Preview of what "Add" will create: fresh exercises first, shuffled by the seed.
  const preview = useMemo(() => {
    if (!showBuilder || !builderFocus) return []
    return buildWorkout(exercises, builderFocus, {
      existingIds: slots.map(s => s.exercise_id),
      limit: builderCount,
      seed: builderSeed,
      recentlyDone,
    })
  }, [showBuilder, builderFocus, exercises, slots, builderCount, builderSeed, recentlyDone])

  const openBuilder = () => {
    setShowBuilder(true); setBuilderView('focus'); setShowPicker(false); setSearchQ('')
    setBuilderFocus(null)
    setBuilderSeed(newBuildSeed())
  }

  const openScan = () => {
    setShowBuilder(true); setBuilderView('scan'); setShowPicker(false); setSearchQ('')
    setBuilderFocus(null)
  }

  const closeBuilder = () => {
    setShowBuilder(false)
    setBuilderView('focus')
    setBuilderFocus(null)
  }

  const pickFocus = (focus: BuildFocusId) => {
    setBuilderFocus(focus)
    setBuilderSeed(newBuildSeed())
  }

  const handleBuild = async (focus: BuildFocusId) => {
    if (preview.length === 0) {
      setNotice({ text: `No new exercises found for ${buildFocusLabel(focus)}`, error: true })
      return
    }
    try {
      const added = await onBuildDay(preview.map(ex => ex.id))
      if (added === 0) {
        setNotice({ text: `No new exercises found for ${buildFocusLabel(focus)}`, error: true })
        return
      }
      closeBuilder()
      setNotice({ text: `Added ${added} exercise${added !== 1 ? 's' : ''} for ${buildFocusLabel(focus)}` })
    } catch (e: unknown) {
      setNotice({ text: toErrorMessage(e, 'Could not build your workout'), error: true })
    }
  }

  const handleScanDone = ({ added, created }: ExerciseScanResult) => {
    closeBuilder()
    const newNote = created > 0
      ? ` (${created} new in your library)`
      : ''
    setNotice({ text: `Added ${added} exercise${added !== 1 ? 's' : ''} from the scan${newNote}` })
  }

  const headerClasses = ['day-card']
  if (isToday && !dayDone) headerClasses.push('day-card--today')
  if (dayDone) headerClasses.push('day-card--done')

  return (
    <section className={expanded ? 'day-section day-section--expanded' : 'day-section'} aria-label={`${day} workout`}>
      {/* Day header card */}
      <div className={headerClasses.join(' ')}>
        <div className="day-card-row">
          {/* Tap/keyboard target to collapse / expand */}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={`${day}, ${dayDateLabel}: ${dayDone ? 'done' : `${completedCount} of ${slots.length} completed`}. ${expanded ? 'Collapse' : 'Expand'}`}
            className="day-expand-btn"
          >
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className={expanded ? 'day-chevron day-chevron--open' : 'day-chevron'}>
              <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className={dayDone ? 'display day-name day-name--done' : 'display day-name'}>{day}</span>
            <span className="day-date">{dayDateLabel}</span>
            {isToday && <span className="day-today-badge">Today</span>}
            {slots.length === 0 && <span className="day-rest">Rest</span>}
          </button>

          {slots.length > 0 && (
            <button
              type="button"
              onClick={handleDayToggle}
              disabled={saving}
              aria-label={dayDone ? `Mark ${day} incomplete` : `Mark ${day} complete`}
              className={dayDone ? 'day-toggle-btn day-toggle-btn--done' : 'day-toggle-btn'}
            >
              {dayDone ? <><span className="check-mark" aria-hidden="true" /> Done</> : `${completedCount}/${slots.length}`}
            </button>
          )}
        </div>

        {/* Capsule progress */}
        {slots.length > 0 && (
          <div aria-hidden="true" className={isToday && !dayDone ? 'day-progress day-progress--today' : 'day-progress'}>
            <div className={dayDone ? 'day-progress-fill day-progress-fill--done' : 'day-progress-fill'} style={{ width: `${(completedCount / slots.length) * 100}%` }} />
          </div>
        )}
        {/* Collapsed: show the muscle areas the day works */}
        {!expanded && slotGroups.length > 0 && (
          <div className="day-areas">
            {slotGroups.map(g => g.label).join(' · ')}
          </div>
        )}
      </div>

      {expanded && (
        <div className="day-body">
          {/* Day toolbar: start workout / select all / delete all */}
          {slots.length > 0 && (
            <div className="day-toolbar">
              <Link
                to={`/strength/start?day=${encodeURIComponent(weekStart)}&weekday=${encodeURIComponent(day)}`}
                className="pill-btn pill-btn--accent"
              >
                <Icon name="workout" size={16} /> Start workout
              </Link>
              <span className="day-toolbar-hint">Select exercises to copy</span>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                onClick={() => setSelected(selCount === slots.length ? new Set() : new Set(slots.map(s => s.id)))}
                className="pill-btn"
              >
                {selCount === slots.length ? 'Deselect all' : 'Select all'}
              </button>
              <button
                type="button"
                onClick={() => void doClear()}
                disabled={saving}
                className="pill-btn pill-btn--danger"
              >
                <Icon name="trash" size={16} /> Delete all
              </button>
            </div>
          )}

          {/* Selection action bar */}
          {selCount > 0 && (
            <div className="day-selection">
              <div className="day-selection-row">
                <span className="display day-selection-title">{selCount} selected</span>
                <div style={{ flex: 1 }} />
                {!isTodayTarget && (
                  <button
                    type="button"
                    onClick={() => void doCopy(today.weekStart, today.weekday, 'today')}
                    disabled={saving}
                    className="pill-btn pill-btn--accent"
                  >
                    <Icon name="copy" size={16} /> Copy to today
                  </button>
                )}
                <button type="button" onClick={() => setSelected(new Set())} className="pill-btn pill-btn--ghost">Clear</button>
              </div>
              <div className="day-copy-label">Copy to…</div>
              <div className="day-copy-targets">
                {WEEKDAYS.filter(d => d !== day).map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => void doCopy(weekStart, d, d)}
                    disabled={saving}
                    className="pill-btn"
                  >
                    {d.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {notice && (
            <div role={notice.error ? 'alert' : 'status'} className={notice.error ? 'day-notice day-notice--error' : 'day-notice'}>
              {notice.error ? <Icon name="alert" size={15} /> : <span className="check-mark" aria-hidden="true" />} {notice.text}
            </div>
          )}

          {/* Exercise slots, grouped by impacted area */}
          {slotGroups.map(({ key, label, items }) => (
            <div key={key || 'untagged'} className="slot-group">
              <AreaHeader label={label} count={items.length} />
              {items.map(slot => {
                const done = slot.completed
                const sel  = selected.has(slot.id)
                const info = exerciseTypeInfo(slot.exercise.exercise_type)
                const rowClasses = ['slot-row']
                if (done) rowClasses.push('slot-row--done')
                if (sel) rowClasses.push('slot-row--selected')
                return (
                  <div key={slot.id} className={rowClasses.join(' ')}>
                    {/* Done checkbox — 44px hit area with 30px visual circle */}
                    <button
                      type="button"
                      onClick={() => handleToggle(slot.id, !done)}
                      disabled={saving}
                      aria-label={done ? `Mark ${slot.exercise.name} incomplete` : `Mark ${slot.exercise.name} complete`}
                      aria-pressed={done}
                      className="slot-check"
                    >
                      <span aria-hidden="true" className={done ? 'slot-check-circle slot-check-circle--done' : 'slot-check-circle'}>
                        {done && <span className="slot-check-mark" aria-hidden="true" />}
                      </span>
                    </button>

                    {/* Selection button — keyboard/touch equivalent of tapping the row */}
                    <button
                      type="button"
                      onClick={() => toggleSelect(slot.id)}
                      aria-pressed={sel}
                      aria-label={`Select ${slot.exercise.name} for copying`}
                      className="slot-select"
                    >
                      <span className={done ? 'slot-name slot-name--done' : 'slot-name'}>
                        {slot.exercise.name}
                      </span>
                      <span className="slot-meta">
                        <span className={done ? 'slot-pill slot-pill--sets slot-pill--done' : 'slot-pill slot-pill--sets'}>
                          {slot.custom_sets ?? slot.exercise.default_sets} sets
                        </span>
                        <span className="slot-pill slot-pill--reps">
                          {slot.custom_reps ?? slot.exercise.default_reps} reps
                        </span>
                        <span className="slot-type" style={{ color: info.color }}>
                          <Icon name={exerciseTypeIcon(slot.exercise.exercise_type)} size={14} /> {info.label}
                        </span>
                      </span>
                      {exerciseMuscles(slot.exercise).length > 1 && (
                        <span className="slot-areas">
                          also {exerciseMuscles(slot.exercise).slice(1, 4).join(' · ')}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectExercise(slot.exercise.id)}
                      aria-label={`View ${slot.exercise.name} details`}
                      title="View exercise details"
                      className="slot-icon-btn slot-info-btn"
                    ><Icon name="info" size={17} /></button>

                    <button
                      type="button"
                      onClick={() => handleRemove(slot.id)}
                      disabled={saving}
                      aria-label={`Remove ${slot.exercise.name}`}
                      className="slot-icon-btn slot-remove-btn"
                    ><Icon name="close" size={17} /></button>
                  </div>
                )
              })}
            </div>
          ))}

          {/* Add exercise picker / workout builder */}
          {showBuilder ? (
            <div className="builder-card">
              <div className="builder-card-head">
                <div className="builder-card-title">
                  <Icon name="spark" size={17} /> Build my day
                </div>
                {builderView === 'focus' && (
                  <button
                    type="button"
                    className="builder-secondary-btn builder-scan-btn"
                    onClick={() => setBuilderView('scan')}
                    disabled={saving}
                  >
                    <Icon name="camera" size={16} /> Scan list
                  </button>
                )}
              </div>
              {builderView === 'scan' ? (
                <ExerciseScanPanel
                  exercises={exercises}
                  existingIds={existingIds}
                  saving={saving}
                  onCreateExercise={onCreateExercise}
                  onAdd={onBuildDay}
                  onRollbackCreatedExercise={onRollbackCreatedExercise}
                  onCancel={closeBuilder}
                  onDone={handleScanDone}
                />
              ) : (
                <>
                  <p className="builder-card-hint">
                    Choose how many exercises and a focus for {day}. You’ll see the picks before anything is added;
                    exercises you did in the last week go to the back of the queue.
                  </p>
                  <ExerciseCountPicker
                    idPrefix={`builder-${day}`}
                    value={builderCount}
                    onChange={setBuilderCount}
                    disabled={saving}
                  />
                  {builderFocus === null ? (
                    <>
                      <div className="builder-label">Focus</div>
                      <FocusPicker onPick={pickFocus} disabled={saving} />
                    </>
                  ) : (
                    <>
                      <div className="builder-label">{buildFocusLabel(builderFocus)} · {preview.length} exercise{preview.length === 1 ? '' : 's'}</div>
                      {preview.length === 0 ? (
                        <div className="picker-empty">No new exercises match this focus.</div>
                      ) : (
                        <ul className="builder-preview" aria-label={`Exercises that will be added to ${day}`} aria-live="polite">
                          {preview.map(ex => {
                            const last = recentlyDone.get(ex.id)
                            const ago = last ? daysAgo(last, todayISO) : null
                            return (
                              <li key={ex.id}>
                                <span className="builder-preview-name">{ex.name}</span>
                                <span className="builder-preview-sub">
                                  {exerciseMuscles(ex).slice(0, 2).join(' · ') || ex.exercise_type.replace('_', ' ')}
                                  {ago !== null ? <span className="builder-preview-recent"> · done {ago === 0 ? 'today' : `${ago}d ago`}</span> : null}
                                </span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      <div className="builder-actions">
                        <button type="button" className="builder-add-btn" onClick={() => void handleBuild(builderFocus)} disabled={saving || preview.length === 0}>
                          Add {preview.length || ''}
                        </button>
                        <button type="button" className="builder-secondary-btn" onClick={() => setBuilderSeed(newBuildSeed())} disabled={saving}>
                          <Icon name="shuffle" size={16} /> Shuffle
                        </button>
                        <button type="button" className="builder-secondary-btn" onClick={() => setBuilderFocus(null)} disabled={saving}>
                          Change focus
                        </button>
                      </div>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={closeBuilder}
                    className="picker-cancel"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          ) : !showPicker ? (
            <div className="day-add-actions">
              <button
                type="button"
                onClick={openBuilder}
                className="day-add-btn"
              >
                <Icon name="spark" size={17} /> Build my day
              </button>
              <button
                type="button"
                onClick={() => { setShowPicker(true); setShowBuilder(false) }}
                className="day-add-btn"
              >
                <Icon name="workout" size={17} /> Add exercise
              </button>
              <button
                type="button"
                onClick={openScan}
                className="day-add-btn"
              >
                <Icon name="camera" size={17} /> Scan list
              </button>
            </div>
          ) : (
            <div className="picker-card">
              <label className="sr-only" htmlFor={`picker-search-${day}`}>Search exercises</label>
              <input
                id={`picker-search-${day}`}
                type="search"
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                placeholder="Search exercises…"
                autoComplete="off"
                autoFocus
                className="picker-search"
              />
              {pickerRows.length > 0 ? (
                <VirtualList
                  items={pickerRows}
                  itemHeight={pickerRowHeight}
                  getKey={row => row.key}
                  maxHeight={280}
                  ariaLabel="Exercise picker"
                  renderItem={row => row.kind === 'header' ? (
                    <div className="picker-header">
                      <AreaHeader label={row.label} count={row.count} style={{ margin: 0, width: '100%' }} />
                    </div>
                  ) : (
                    <div className="picker-item-wrap">
                      <button
                        type="button"
                        onClick={() => void handleAdd(row.ex.id)}
                        disabled={saving}
                        className="picker-item"
                      >
                        <span className="picker-item-name">{row.ex.name}</span>
                        <span className="picker-item-sub">
                          {row.ex.default_sets} sets · {row.ex.default_reps}{exerciseMuscles(row.ex).length > 1 ? ` · also ${exerciseMuscles(row.ex).slice(1, 3).join(', ')}` : ''}
                        </span>
                      </button>
                    </div>
                  )}
                />
              ) : (
                <div className="picker-empty">No exercises found</div>
              )}
              <button type="button" onClick={() => { setShowPicker(false); setSearchQ('') }} className="picker-cancel">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function dayWorkoutPropsEqual(prev: DayWorkoutProps, next: DayWorkoutProps): boolean {
  if (
    prev.day !== next.day || prev.weekStart !== next.weekStart ||
    prev.saving !== next.saving || prev.dayDone !== next.dayDone || prev.isToday !== next.isToday ||
    prev.expanded !== next.expanded ||
    prev.exercises !== next.exercises ||
    prev.today.weekStart !== next.today.weekStart || prev.today.weekday !== next.today.weekday ||
    prev.onToggleExpand !== next.onToggleExpand || prev.onAdd !== next.onAdd ||
    prev.onBuildDay !== next.onBuildDay || prev.onCreateExercise !== next.onCreateExercise ||
    prev.onRollbackCreatedExercise !== next.onRollbackCreatedExercise ||
    prev.recentlyDone !== next.recentlyDone ||
    prev.onRemove !== next.onRemove || prev.onToggle !== next.onToggle ||
    prev.onDayToggle !== next.onDayToggle || prev.onCopy !== next.onCopy ||
    prev.onClearDay !== next.onClearDay || prev.onInspectExercise !== next.onInspectExercise
  ) return false
  const a = prev.slots
  const b = next.slots
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]
    const y = b[i]
    if (
      x.id !== y.id || x.completed !== y.completed || x.custom_sets !== y.custom_sets ||
      x.custom_reps !== y.custom_reps || x.notes !== y.notes || x.sort_order !== y.sort_order ||
      x.exercise !== y.exercise || x.weekday !== y.weekday || x.week_start !== y.week_start
    ) return false
  }
  return true
}

export default memo(DayWorkout, dayWorkoutPropsEqual)
