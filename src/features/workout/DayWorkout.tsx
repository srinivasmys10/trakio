import { useEffect, useState } from 'react'
import AreaHeader from './AreaHeader'
import { groupByArea } from './groupByArea'
import { formatDayMonth, weekdayToDate } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import {
  WEEKDAYS, exerciseTypeInfo,
  type ExerciseLibraryItem, type Weekday, type WorkoutSlot,
} from '../../types'

const smallBtn = (color: string, bg: string, border: string): React.CSSProperties => ({
  minHeight: 44, padding: '9px 14px', borderRadius: 999, fontSize: 11, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'inherit', color, background: bg, border: `1px solid ${border}`,
})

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
  onAdd:             (exerciseId: number) => Promise<void>
  onRemove:          (id: number) => Promise<void>
  onToggle:          (id: number, completed: boolean) => Promise<void>
  onDayToggle:       (completed: boolean) => Promise<void>
  onCopy:            (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:        () => Promise<void>
  onInspectExercise: (exerciseId: number) => void
}

export default function DayWorkout({
  day, slots, exercises, saving, weekStart, dayDone, isToday, expanded, today,
  onToggleExpand, onAdd, onRemove, onToggle, onDayToggle, onCopy, onClearDay, onInspectExercise,
}: DayWorkoutProps) {
  const [showPicker, setShowPicker] = useState(false)
  const [searchQ,    setSearchQ]    = useState('')
  const [selectedRaw, setSelected]  = useState<Set<number>>(new Set())
  const [notice,     setNotice]     = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 2800)
    return () => clearTimeout(t)
  }, [notice])

  const q = searchQ.trim().toLowerCase()
  const filtered = exercises.filter(ex =>
    !q ||
    ex.name.toLowerCase().includes(q) ||
    ex.exercise_type.includes(q) ||
    ex.impact_areas.some(a => a.toLowerCase().includes(q))
  )

  const pickerGroups = groupByArea(filtered, ex => ex)
  const slotGroups   = groupByArea(slots, sl => sl.exercise)

  // Only count selections for slots that still exist (removed / cleared ones drop out)
  const selected = new Set([...selectedRaw].filter(id => slots.some(s => s.id === id)))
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
    if (!window.confirm(`Delete all ${slots.length} exercise${slots.length !== 1 ? 's' : ''} on ${day}?`)) return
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
      await onAdd(exerciseId)
      setShowPicker(false)
      setSearchQ('')
    } catch (e: unknown) {
      setNotice({ text: toErrorMessage(e, 'Could not add exercise'), error: true })
    }
  }

  return (
    <section style={{ marginBottom: expanded ? 20 : 8 }} aria-label={`${day} workout`}>
      {/* Day header card */}
      <div style={{
        borderRadius: 24,
        background: isToday && !dayDone ? 'var(--text-primary)' : 'var(--surface)',
        color: isToday && !dayDone ? 'var(--on-accent)' : 'var(--text-primary)',
        boxShadow: dayDone ? 'inset 0 0 0 1.5px var(--green)' : 'none',
        padding: '10px 14px',
        transition: 'background 0.2s',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          {/* Tap/keyboard target to collapse / expand */}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={`${day}, ${dayDateLabel}: ${dayDone ? 'done' : `${completedCount} of ${slots.length} completed`}. ${expanded ? 'Collapse' : 'Expand'}`}
            style={{
              flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 10,
              background: 'none', border: 'none', color: 'inherit', cursor: 'pointer',
              textAlign: 'left', fontFamily: 'inherit', padding: 0,
            }}
          >
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" style={{ flexShrink: 0, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s', opacity: 0.7 }}>
              <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="display" style={{ fontSize: 22, lineHeight: 1, color: dayDone ? 'var(--green)' : 'inherit' }}>{day}</span>
            <span style={{ fontSize: 11, opacity: 0.75, fontFamily: 'var(--font-mono)' }}>{dayDateLabel}</span>
            {isToday && (
              <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--on-accent)', background: 'var(--green)', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Today</span>
            )}
            {slots.length === 0 && <span style={{ fontSize: 11, opacity: 0.75 }}>Rest</span>}
          </button>

          {slots.length > 0 && (
            <button
              type="button"
              onClick={handleDayToggle}
              disabled={saving}
              aria-label={dayDone ? `Mark ${day} incomplete` : `Mark ${day} complete`}
              style={{
                display: 'flex', alignItems: 'center', gap: 4, minHeight: 44,
                padding: '5px 14px', borderRadius: 999, border: 'none', cursor: saving ? 'not-allowed' : 'pointer',
                fontSize: 11, fontWeight: 800, transition: 'background 0.2s',
                background: dayDone ? 'var(--green)' : 'color-mix(in srgb, currentColor 15%, transparent)',
                color: dayDone ? 'var(--on-accent)' : 'inherit',
                fontFamily: 'inherit',
              }}
            >
              {dayDone ? '✓ Done' : `${completedCount}/${slots.length}`}
            </button>
          )}
        </div>

        {/* Capsule progress */}
        {slots.length > 0 && (
          <div aria-hidden="true" style={{ height: 8, marginTop: 8, borderRadius: 999, background: isToday && !dayDone ? 'color-mix(in srgb, currentColor 15%, transparent)' : 'var(--bg-track)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(completedCount / slots.length) * 100}%`, borderRadius: 999, background: dayDone ? 'var(--green)' : 'var(--amber)', transition: 'width 0.3s' }} />
          </div>
        )}
        {/* Collapsed: show the muscle areas the day works */}
        {!expanded && slotGroups.length > 0 && (
          <div style={{ fontSize: 11, opacity: 0.8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 6 }}>
            {slotGroups.map(g => g.label).join(' · ')}
          </div>
        )}
      </div>

      {expanded && (
        <div style={{ marginTop: 10 }}>
          {/* Day toolbar: select all / delete all */}
          {slots.length > 0 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Select exercises to copy</span>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                onClick={() => setSelected(selCount === slots.length ? new Set() : new Set(slots.map(s => s.id)))}
                style={smallBtn('var(--text-secondary)', 'var(--bg-input)', 'var(--border)')}
              >
                {selCount === slots.length ? 'Deselect all' : 'Select all'}
              </button>
              <button
                type="button"
                onClick={() => void doClear()}
                disabled={saving}
                style={smallBtn('var(--red)', 'color-mix(in srgb, var(--red) 8%, transparent)', 'color-mix(in srgb, var(--red) 30%, transparent)')}
              >
                <span aria-hidden="true">🗑</span> Delete all
              </button>
            </div>
          )}

          {/* Selection action bar */}
          {selCount > 0 && (
            <div style={{ background: 'var(--surface)', boxShadow: 'inset 0 0 0 1.5px var(--text-primary)', borderRadius: 24, padding: 14, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <span className="display" style={{ fontSize: 16, color: 'var(--text-primary)' }}>{selCount} selected</span>
                <div style={{ flex: 1 }} />
                {!isTodayTarget && (
                  <button
                    type="button"
                    onClick={() => void doCopy(today.weekStart, today.weekday, 'today')}
                    disabled={saving}
                    style={{ ...smallBtn('var(--on-accent)', 'var(--green)', 'var(--green)'), padding: '8px 16px' }}
                  >
                    <span aria-hidden="true">📋</span> Copy to today
                  </button>
                )}
                <button type="button" onClick={() => setSelected(new Set())} style={smallBtn('var(--text-muted)', 'transparent', 'var(--border)')}>Clear</button>
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>Copy to…</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {WEEKDAYS.filter(d => d !== day).map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => void doCopy(weekStart, d, d)}
                    disabled={saving}
                    style={smallBtn('var(--text-primary)', 'var(--bg-input)', 'var(--border)')}
                  >
                    {d.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {notice && (
            <div role={notice.error ? 'alert' : 'status'} style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: notice.error ? 'var(--red)' : 'var(--green)' }}>
              {notice.error ? '⚠ ' : '✓ '}{notice.text}
            </div>
          )}

          {/* Exercise slots, grouped by impacted area */}
          {slotGroups.map(({ key, label, items }) => (
            <div key={key || 'untagged'} style={{ marginBottom: 6 }}>
              <AreaHeader label={label} count={items.length} />
              {items.map(slot => {
                const done = slot.completed
                const sel  = selected.has(slot.id)
                const info = exerciseTypeInfo(slot.exercise.exercise_type)
                return (
                  <div
                    key={slot.id}
                    style={{
                      background: 'var(--surface)',
                      boxShadow: sel ? 'inset 0 0 0 2px var(--text-primary)' : done ? 'inset 0 0 0 1px color-mix(in srgb, var(--green) 40%, transparent)' : 'none',
                      borderRadius: 22, padding: '8px 10px', marginBottom: 8,
                      display: 'flex', alignItems: 'flex-start', gap: 6,
                      opacity: done ? 0.9 : 1, transition: 'box-shadow 0.2s, opacity 0.2s',
                    }}
                  >
                    {/* Done checkbox — 44px hit area with 30px visual circle */}
                    <button
                      type="button"
                      onClick={() => handleToggle(slot.id, !done)}
                      disabled={saving}
                      aria-label={done ? `Mark ${slot.exercise.name} incomplete` : `Mark ${slot.exercise.name} complete`}
                      aria-pressed={done}
                      style={{ flexShrink: 0, width: 44, height: 44, background: 'transparent', border: 'none', cursor: saving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                    >
                      <span aria-hidden="true" style={{
                        width: 30, height: 30, borderRadius: '50%',
                        border: `2px solid ${done ? 'var(--green)' : 'var(--checkbox-off)'}`,
                        background: done ? 'var(--green)' : 'transparent',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        transition: 'background 0.18s, border-color 0.18s',
                      }}>
                        {done && <span style={{ color: 'var(--on-accent)', fontSize: 14, fontWeight: 800, lineHeight: 1 }}>✓</span>}
                      </span>
                    </button>

                    {/* Selection button — keyboard/touch equivalent of tapping the row */}
                    <button
                      type="button"
                      onClick={() => toggleSelect(slot.id)}
                      aria-pressed={sel}
                      aria-label={`Select ${slot.exercise.name} for copying`}
                      style={{
                        flex: 1, minWidth: 0, minHeight: 44, background: 'none', border: 'none',
                        textAlign: 'left', padding: '2px 0', cursor: 'pointer', color: 'inherit', fontFamily: 'inherit',
                      }}
                    >
                      <span style={{
                        display: 'block', fontSize: 15, fontWeight: 700,
                        color: done ? 'var(--text-muted)' : 'var(--text-primary)',
                        textDecoration: done ? 'line-through' : 'none',
                      }}>
                        {slot.exercise.name}
                      </span>
                      <span style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 11px', borderRadius: 999, background: done ? 'var(--bg-input)' : 'var(--green)', color: done ? 'var(--text-muted)' : 'var(--on-accent)' }}>
                          {slot.custom_sets ?? slot.exercise.default_sets} sets
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 11px', borderRadius: 999, background: 'var(--bg-input)', color: done ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                          {slot.custom_reps ?? slot.exercise.default_reps} reps
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 600, color: info.color, padding: '3px 0' }}>
                          <span aria-hidden="true">{info.icon}</span> {info.label}
                        </span>
                      </span>
                      {slot.exercise.impact_areas.length > 1 && (
                        <span style={{ display: 'block', fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                          also {slot.exercise.impact_areas.slice(1, 4).join(' · ')}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectExercise(slot.exercise.id)}
                      aria-label={`View ${slot.exercise.name} details`}
                      title="View exercise details"
                      style={{ width: 44, height: 44, background: 'var(--bg-input)', border: 'none', borderRadius: '50%', color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, fontStyle: 'italic', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontFamily: 'serif' }}
                    >i</button>

                    <button
                      type="button"
                      onClick={() => handleRemove(slot.id)}
                      disabled={saving}
                      aria-label={`Remove ${slot.exercise.name}`}
                      style={{ width: 44, height: 44, background: 'var(--bg-input)', border: 'none', borderRadius: '50%', color: 'var(--red)', fontSize: 17, cursor: saving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                    >×</button>
                  </div>
                )
              })}
            </div>
          ))}

          {/* Add exercise picker */}
          {!showPicker ? (
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              style={{ width: '100%', minHeight: 44, padding: '13px 16px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer', justifyContent: 'center', border: '1.5px dashed var(--green)', background: 'transparent', color: 'var(--green)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <span aria-hidden="true">💪</span> Add exercise
            </button>
          ) : (
            <div style={{ background: 'var(--surface)', borderRadius: 24, padding: 14 }}>
              <label className="sr-only" htmlFor={`picker-search-${day}`}>Search exercises</label>
              <input
                id={`picker-search-${day}`}
                type="search"
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                placeholder="Search exercises…"
                autoComplete="off"
                autoFocus
                style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', borderRadius: 16, color: 'var(--text-primary)', fontSize: 16, padding: '11px 14px', fontFamily: 'inherit', width: '100%', boxSizing: 'border-box', marginBottom: 10 }}
              />
              <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                {pickerGroups.map(g => (
                  <div key={g.key || 'untagged'} style={{ marginBottom: 10 }}>
                    <AreaHeader label={g.label} count={g.items.length} />
                    {g.items.map(ex => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => void handleAdd(ex.id)}
                        disabled={saving}
                        style={{ width: '100%', minHeight: 44, padding: '11px 14px', borderRadius: 18, marginBottom: 5, fontSize: 13, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', textAlign: 'left', background: 'var(--bg-input)', border: 'none', color: 'var(--text-primary)', fontFamily: 'inherit' }}
                      >
                        <span style={{ display: 'block' }}>{ex.name}</span>
                        <span style={{ display: 'block', fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                          {ex.default_sets} sets · {ex.default_reps}{ex.impact_areas.length > 1 ? ` · also ${ex.impact_areas.slice(1, 3).join(', ')}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
                {filtered.length === 0 && <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--text-muted)', fontSize: 13 }}>No exercises found</div>}
              </div>
              <button type="button" onClick={() => { setShowPicker(false); setSearchQ('') }} style={{ marginTop: 8, minHeight: 44, padding: '8px 12px', background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
