import { useState } from 'react'
import WeekPicker from '../../components/WeekPicker'
import DayWorkout from './DayWorkout'
import { addWeeks, formatWeekRange } from '../../lib/dates'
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
  onAddSlot:          (params: { weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string }) => Promise<void>
  onToggleCompleted:  (id: number, completed: boolean, weekday: Weekday, weekStart: string) => Promise<void>
  onMarkDayDone:      (weekStart: string, weekday: Weekday, completed: boolean) => Promise<void>
  onRemoveSlot:       (id: number) => Promise<void>
  onCopySlots:        (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:         (weekStart: string, weekday: Weekday) => Promise<void>
  onOpenExercise:     (exercise: ExerciseLibraryItem) => void
}

export default function WeekPlanTab({
  weekStart, onWeekStartChange, today, slots, dayCompletions, exercises,
  loading, error, saving, onRetry, onAddSlot, onToggleCompleted,
  onMarkDayDone, onRemoveSlot, onCopySlots, onClearDay, onOpenExercise,
}: WeekPlanTabProps) {
  const [showPicker, setShowPicker] = useState(false)

  // Which days are expanded. Default: today (if viewing the current week), else all collapsed.
  const defaultExpanded = (ws: string): Set<Weekday> =>
    ws === today.weekStart ? new Set<Weekday>([today.weekday]) : new Set<Weekday>()
  // Overrides are tied to the week they were made in; changing week falls back to the default
  const [expandState, setExpandState] = useState<{ week: string; days: Set<Weekday> } | null>(null)
  const expandedDays = expandState && expandState.week === weekStart ? expandState.days : defaultExpanded(weekStart)
  const setExpandedDays = (days: Set<Weekday>) => setExpandState({ week: weekStart, days })
  const toggleDay = (d: Weekday) => {
    const n = new Set(expandedDays)
    if (n.has(d)) n.delete(d)
    else n.add(d)
    setExpandedDays(n)
  }
  const allExpanded = expandedDays.size === WEEKDAYS.length

  const slotsFor = (day: Weekday) => slots.filter(s => s.weekday === day).sort((a, b) => a.sort_order - b.sort_order)
  const doneN = slots.filter(x => x.completed).length
  const maxN  = Math.max(1, ...WEEKDAYS.map(d => slotsFor(d).length))

  return (
    <>
      {/* Week navigation */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
        <button
          type="button"
          onClick={() => onWeekStartChange(addWeeks(weekStart, -1))}
          aria-label="Previous week"
          style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', cursor: 'pointer', fontSize: 18, flexShrink: 0 }}
        >←</button>

        <div style={{ position: 'relative', textAlign: 'center', flex: 1, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => setShowPicker(v => !v)}
            aria-haspopup="dialog"
            aria-expanded={showPicker}
            style={{ background: 'var(--surface)', border: 'none', cursor: 'pointer', padding: '8px 18px', minHeight: 44, borderRadius: 999, color: 'var(--text-primary)', width: '100%' }}
          >
            <span className="display" style={{ fontSize: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              {formatWeekRange(weekStart)}
              <span aria-hidden="true" style={{ fontSize: 9, color: 'var(--text-muted)' }}>{showPicker ? '▲' : '▼'}</span>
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
          style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', cursor: 'pointer', fontSize: 18, flexShrink: 0 }}
        >→</button>
      </div>

      {loading && (
        <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
          Loading…
        </div>
      )}

      {!loading && error && (
        <div role="alert" style={{
          background: 'color-mix(in srgb, var(--red) 8%, transparent)',
          border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)',
          borderRadius: 14, padding: 14, fontSize: 13, color: 'var(--red)', marginBottom: 14,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
        }}>
          <span>⚠ {error}</span>
          <button
            type="button"
            onClick={onRetry}
            style={{ minHeight: 44, padding: '8px 16px', borderRadius: 999, border: 'none', background: 'var(--red)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
          >Retry</button>
        </div>
      )}

      {!loading && !error && (
        <>
          {/* Week progress — dashboard card with capsule bars */}
          <div style={{ background: 'var(--surface)', borderRadius: 24, padding: '18px 18px 14px', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <h2 className="display" style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, fontWeight: 500 }}>Week progress</h2>
                <div className="display" style={{ fontSize: 44, lineHeight: 1.05, color: 'var(--text-primary)' }}>
                  <span style={{ color: 'var(--green)' }}>{doneN}</span><span style={{ color: 'var(--text-muted)', fontSize: 28 }}>/{slots.length}</span>
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--green)', marginRight: 6 }} />Done</span>
                <span><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--amber)', marginRight: 6 }} />To do</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', height: 84 }}>
              {WEEKDAYS.map(d => {
                const total = slotsFor(d).length
                const dn    = slotsFor(d).filter(x => x.completed).length
                const h     = total === 0 ? 14 : 28 + (total / maxN) * 56
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExpandedDays(new Set<Weekday>([d]))}
                    aria-label={`${d}: ${dn} of ${total} done. Show ${d}`}
                    style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    <span aria-hidden="true" style={{ width: '100%', height: h, borderRadius: 999, background: total === 0 ? 'var(--bg-track)' : 'var(--amber)', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                      {total > 0 && <span style={{ width: '100%', height: `${(dn / total) * 100}%`, background: 'var(--green)', borderRadius: 999, transition: 'height 0.3s' }} />}
                    </span>
                  </button>
                )
              })}
            </div>
            <div aria-hidden="true" style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              {WEEKDAYS.map(d => {
                const isT = today.weekStart === weekStart && today.weekday === d
                return (
                  <div key={d} style={{ flex: 1, textAlign: 'center', fontSize: 10, fontWeight: 800, color: isT ? 'var(--on-accent)' : 'var(--text-muted)', background: isT ? 'var(--text-primary)' : 'transparent', borderRadius: 999, padding: '2px 0' }}>{d.slice(0, 1)}</div>
                )
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <button
              type="button"
              onClick={() => setExpandedDays(allExpanded ? new Set() : new Set<Weekday>(WEEKDAYS))}
              style={{ background: 'var(--surface)', border: 'none', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', padding: '7px 14px', minHeight: 44, borderRadius: 999 }}
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          </div>

          {WEEKDAYS.map(day => (
            <DayWorkout
              key={day}
              day={day}
              slots={slotsFor(day)}
              exercises={exercises}
              saving={saving}
              weekStart={weekStart}
              dayDone={dayCompletions.some(d => d.weekday === day && d.week_start === weekStart && d.completed)}
              isToday={today.weekStart === weekStart && today.weekday === day}
              expanded={expandedDays.has(day)}
              today={today}
              onToggleExpand={() => toggleDay(day)}
              onCopy={onCopySlots}
              onClearDay={() => onClearDay(weekStart, day)}
              onAdd={exId => onAddSlot({ weekStart, weekday: day, exerciseId: exId })}
              onRemove={onRemoveSlot}
              onInspectExercise={id => {
                const ex = exercises.find(e => e.id === id)
                if (ex) onOpenExercise(ex)
              }}
              onToggle={(id, completed) => onToggleCompleted(id, completed, day, weekStart)}
              onDayToggle={completed => onMarkDayDone(weekStart, day, completed)}
            />
          ))}
        </>
      )}
    </>
  )
}
