import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import WorkoutCalendar from '../overview/WorkoutCalendar'
import WeekPlanTab from './WeekPlanTab'
import LibraryPanel from '../library/LibraryPanel'
import ExerciseDetail from '../library/ExerciseDetail'
import ExerciseForm from '../library/ExerciseForm'
import Card from '../../components/Card'
import { useAuth } from '../../hooks/useAuth'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import { useWorkoutPlan } from '../../hooks/useWorkoutPlan'
import { useLastPerformed } from '../../hooks/useLastPerformed'
import { useToday } from '../../hooks/useToday'
import {
  isValidISODate, localISO, mondayOf, parseISO, weekdayIndex,
} from '../../lib/dates'
import {
  WEEKDAYS,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type Weekday,
} from '../../types'

type Tab = 'overview' | 'plan' | 'library'

const TABS: readonly (readonly [Tab, string])[] = [
  ['overview', 'Overview'],
  ['plan',     'Week Plan'],
  ['library',  'Library'],
]

export default function WorkoutPlanner() {
  const [searchParams, setSearchParams] = useSearchParams()

  // ── URL state: ?tab=…&week=YYYY-MM-DD&exercise=<id> ───────────────────────
  const rawTab = searchParams.get('tab')
  const tab: Tab = rawTab === 'overview' || rawTab === 'library' ? rawTab : 'plan'

  const todayISO = useToday()
  const todayDate = parseISO(todayISO)
  const todayWeekStart = localISO(mondayOf(todayDate))
  const todayWeekday = WEEKDAYS[weekdayIndex(todayDate)]
  const today = { weekStart: todayWeekStart, weekday: todayWeekday }

  const rawWeek = searchParams.get('week')
  const weekStart = rawWeek && isValidISODate(rawWeek)
    ? localISO(mondayOf(parseISO(rawWeek)))
    : todayWeekStart

  const rawExercise = searchParams.get('exercise')
  const selectedExerciseId = rawExercise && /^\d+$/.test(rawExercise) ? Number(rawExercise) : null

  const patchParams = useCallback((mutate: (p: URLSearchParams) => void, replace = false) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      mutate(next)
      return next
    }, { replace })
  }, [setSearchParams])

  const setTab = useCallback((nextTab: Tab) => {
    patchParams(p => {
      p.set('tab', nextTab)
      p.delete('exercise')
    })
  }, [patchParams])

  const setWeekStart = useCallback((iso: string) => {
    patchParams(p => { p.set('week', iso) })
  }, [patchParams])

  const [detailEditItem, setDetailEditItem] = useState<ExerciseLibraryItem | null>(null)

  const openExercise = useCallback((ex: ExerciseLibraryItem) => {
    setDetailEditItem(null)
    patchParams(p => { p.set('exercise', String(ex.id)) })
  }, [patchParams])

  const closeExercise = useCallback(() => {
    setDetailEditItem(null)
    patchParams(p => { p.delete('exercise') })
  }, [patchParams])

  // ── Data ──────────────────────────────────────────────────────────────────
  const { user } = useAuth()
  const currentUserId = user?.id ?? null

  const {
    exercises, loading: libLoading, error: libError, saving: libSaving,
    add, update, remove, refetch: refetchLib,
  } = useExerciseLibrary()
  const {
    slots, dayCompletions, loading: planLoading, error: planError, saving: planSaving,
    addSlot, toggleCompleted, markDayDone, removeSlot, copySlots, clearDay, refetch: refetchPlan,
  } = useWorkoutPlan(weekStart)
  const {
    lastPerformed, loading: lastPerformedLoading, error: lastPerformedError,
  } = useLastPerformed(selectedExerciseId)

  const selectedExercise = selectedExerciseId !== null
    ? exercises.find(ex => ex.id === selectedExerciseId) ?? null
    : null
  const detailOpen = selectedExercise !== null

  // Clear a stale ?exercise= id once the library has loaded.
  useEffect(() => {
    if (libLoading || selectedExerciseId === null) return
    if (!exercises.some(e => e.id === selectedExerciseId)) {
      patchParams(p => { p.delete('exercise') }, true)
    }
  }, [libLoading, selectedExerciseId, exercises, patchParams])

  const handleAdd = useCallback(async (item: NewExerciseLibraryItem, blob: Blob | null) => {
    await add(item, blob)
  }, [add])

  const handleUpdate = useCallback(async (
    id: number,
    item: Partial<NewExerciseLibraryItem>,
    blob: Blob | null,
    previousAudioUrl: string | null,
  ) => {
    await update(id, item, blob, previousAudioUrl)
  }, [update])

  const handlePlanExercise = async (ex: ExerciseLibraryItem) => {
    await addSlot({ weekStart: todayWeekStart, weekday: todayWeekday, exerciseId: ex.id })
    patchParams(p => {
      p.set('week', todayWeekStart)
      p.set('tab', 'plan')
      p.delete('exercise')
    })
  }

  const retryWeek = () => {
    if (planError) void refetchPlan()
    if (libError) void refetchLib()
  }

  const onTabKeyDown = (e: React.KeyboardEvent, current: Tab) => {
    const idx = TABS.findIndex(([id]) => id === current)
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TABS.length - 1
    if (next === null) return
    e.preventDefault()
    const nextTab = TABS[next][0]
    setTab(nextTab)
    document.getElementById(`tab-${nextTab}`)?.focus()
  }

  return (
    <div className="fade-in" style={{ maxWidth: detailOpen ? 1120 : 680, margin: '0 auto' }}>
      {detailOpen && selectedExercise ? (
        detailEditItem?.id === selectedExercise.id ? (
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <button onClick={() => setDetailEditItem(null)} className="exercise-detail-back" type="button">
              <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>←</span> {selectedExercise.name}
            </button>
            <Card style={{ marginBottom: 14, borderColor: 'color-mix(in srgb, var(--blue) 35%, transparent)' }}>
              <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--blue)', marginBottom: 12, marginTop: 0 }}>
                ✏ Edit: {selectedExercise.name}
              </h2>
              <ExerciseForm
                initial={selectedExercise}
                saving={libSaving}
                onSave={async (item, blob) => {
                  await update(selectedExercise.id, item, blob, selectedExercise.audio_url)
                  setDetailEditItem(null)
                }}
                onCancel={() => setDetailEditItem(null)}
              />
            </Card>
          </div>
        ) : (
          <ExerciseDetail
            exercise={selectedExercise}
            saving={libSaving}
            backLabel={tab === 'plan' ? 'Week Plan' : 'Library'}
            lastPerformed={lastPerformed}
            lastPerformedLoading={lastPerformedLoading}
            lastPerformedError={lastPerformedError}
            onBack={closeExercise}
            onEdit={() => setDetailEditItem(selectedExercise)}
            onDelete={async () => {
              await remove(selectedExercise.id, selectedExercise.audio_url)
              closeExercise()
            }}
            onPlan={handlePlanExercise}
          />
        )
      ) : (
        <>
          {/* ── Tabs ── */}
          <div
            role="tablist"
            aria-label="Workout planner sections"
            style={{ display: 'flex', gap: 6, marginBottom: 18, overflowX: 'auto' }}
          >
            {TABS.map(([t, label]) => (
              <button
                key={t}
                id={`tab-${t}`}
                type="button"
                role="tab"
                aria-selected={tab === t}
                aria-controls="workout-panel"
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                onKeyDown={e => onTabKeyDown(e, t)}
                style={{ flex: 1, minHeight: 44, padding: '12px 8px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: 'none', fontFamily: 'inherit', transition: 'background 0.2s, color 0.2s', whiteSpace: 'nowrap', background: tab === t ? 'var(--green)' : 'var(--surface)', color: tab === t ? 'var(--on-accent)' : 'var(--text-secondary)' }}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            id="workout-panel"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
          >
            {/* ── Overview tab ── */}
            {tab === 'overview' && <WorkoutCalendar />}

            {/* ── Week Plan ── */}
            {tab === 'plan' && (
              <WeekPlanTab
                weekStart={weekStart}
                onWeekStartChange={setWeekStart}
                today={today as { weekStart: string; weekday: Weekday }}
                slots={slots}
                dayCompletions={dayCompletions}
                exercises={exercises}
                loading={planLoading || libLoading}
                error={planError ?? libError}
                saving={planSaving}
                onRetry={retryWeek}
                onAddSlot={addSlot}
                onToggleCompleted={toggleCompleted}
                onMarkDayDone={markDayDone}
                onRemoveSlot={removeSlot}
                onCopySlots={copySlots}
                onClearDay={clearDay}
                onOpenExercise={openExercise}
              />
            )}

            {/* ── Exercise Library ── */}
            {tab === 'library' && (
              <>
                <h2 className="sr-only">Exercise Library</h2>
                {libLoading && (
                  <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                    Loading library…
                  </div>
                )}
                {!libLoading && libError && (
                  <div role="alert" style={{ background: 'color-mix(in srgb, var(--red) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', borderRadius: 14, padding: 14, fontSize: 13, color: 'var(--red)', marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <span>⚠ {libError}</span>
                    <button
                      type="button"
                      onClick={() => void refetchLib()}
                      style={{ minHeight: 44, padding: '8px 16px', borderRadius: 999, border: 'none', background: 'var(--red)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                    >Retry</button>
                  </div>
                )}
                {!libLoading && (
                  <LibraryPanel
                    exercises={exercises}
                    saving={libSaving}
                    currentUserId={currentUserId}
                    onOpen={openExercise}
                    onAdd={handleAdd}
                    onUpdate={handleUpdate}
                    onRemove={remove}
                  />
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
