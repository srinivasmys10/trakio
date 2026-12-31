import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import WorkoutCalendar from '../overview/WorkoutCalendar'
import WeekPlanTab from './WeekPlanTab'
import LibraryPanel from '../library/LibraryPanel'
import ExerciseDetail from '../library/ExerciseDetail'
import ExerciseForm from '../library/ExerciseForm'
import Card from '../../components/Card'
import Icon, { type IconName } from '../../components/Icon'
import { useAuth } from '../../hooks/useAuth'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import { useWorkoutPlan } from '../../hooks/useWorkoutPlan'
import { useLastPerformed } from '../../hooks/useLastPerformed'
import { useToday } from '../../hooks/useToday'
import { useToast } from '../../components/toastContext'
import { toErrorMessage } from '../../lib/errors'
import {
  isValidISODate, localISO, mondayOf, parseISO, weekdayIndex,
} from '../../lib/dates'
import {
  WEEKDAYS,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type Weekday,
} from '../../types'

// The strength home is a lazy chunk: the planner stays the eager default and
// the full strength history/PR UI loads only when its tab is opened.
const StrengthHome = lazy(() => import('../strength/StrengthHome'))

type Tab = 'plan' | 'strength' | 'overview' | 'library'

const TABS: readonly (readonly [Tab, string, IconName])[] = [
  ['plan',     'Week plan',        'plans'],
  ['strength', 'Strength',         'workout'],
  ['overview', 'Overview',         'calendar'],
  ['library',  'Library',          'search'],
]

export default function WorkoutPlanner() {
  const [searchParams, setSearchParams] = useSearchParams()

  // ── URL state: ?tab=…&week=YYYY-MM-DD&day=Monday&exercise=<id> ────────────
  const rawTab = searchParams.get('tab')
  const tab: Tab = rawTab === 'overview' || rawTab === 'library' || rawTab === 'strength' ? rawTab : 'plan'

  const todayISO = useToday()
  const todayDate = parseISO(todayISO)
  const todayWeekStart = localISO(mondayOf(todayDate))
  const todayWeekday = WEEKDAYS[weekdayIndex(todayDate)]
  const today = useMemo(
    () => ({ weekStart: todayWeekStart, weekday: todayWeekday }),
    [todayWeekStart, todayWeekday],
  )

  const rawWeek = searchParams.get('week')
  const weekStart = rawWeek && isValidISODate(rawWeek)
    ? localISO(mondayOf(parseISO(rawWeek)))
    : todayWeekStart

  const rawDay = searchParams.get('day')
  const selectedDay = rawDay && (WEEKDAYS as readonly string[]).includes(rawDay)
    ? rawDay as Weekday
    : null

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
    patchParams(p => {
      p.set('week', iso)
      p.delete('day')
    })
  }, [patchParams])

  const setSelectedDay = useCallback((day: Weekday) => {
    patchParams(p => { p.set('day', day) }, true)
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
    add, update, remove, restore, hide, unhide, publish, discard, hiddenExercises, refetch: refetchLib,
  } = useExerciseLibrary()

  const {
    slots, dayCompletions, loading: planLoading, error: planError, saving: planSaving,
    addSlot, addSlots, toggleCompleted, markDayDone, removeSlot, copySlots, clearDay,
    restoreSlots, refetch: refetchPlan,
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

  const handleAdd = useCallback(async (item: NewExerciseLibraryItem) => {
    await add(item)
  }, [add])

  const handleUpdate = useCallback(async (id: number, item: Partial<NewExerciseLibraryItem>) => {
    await update(id, item)
  }, [update])

  const handlePlanExercise = async (ex: ExerciseLibraryItem) => {
    const added = await addSlot({ weekStart: todayWeekStart, weekday: todayWeekday, exerciseId: ex.id })
    if (!added) throw new Error('Another change is still saving. Please try again.')
    patchParams(p => {
      p.set('week', todayWeekStart)
      p.set('tab', 'plan')
      p.delete('day')
      p.delete('exercise')
    })
  }

  // ── Remove / clear with Undo ──────────────────────────────────────────────
  // Refs keep the handlers stable so memoized day cards don't re-render on
  // every slot change (see PERFORMANCE.md).
  const toast = useToast()

  // Deleting hides the exercise from the library (plans that use it keep it).
  // Undo puts it back, so no confirmation box is needed.
  const removeExercise = useCallback(async (id: number) => {
    const ex = exercises.find(item => item.id === id)
    await remove(id)
    toast({
      title: ex ? `Deleted “${ex.name}”` : 'Exercise deleted',
      description: 'Removed from the library. Plans that already use it keep it.',
      tone: 'info',
      action: {
        label: 'Undo',
        onAction: () => {
          restore(id)
            .then(() => toast({ title: ex ? `Restored “${ex.name}”` : 'Exercise restored', tone: 'success' }))
            .catch(e => toast({ title: 'Could not restore that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
        },
      },
    })
  }, [exercises, remove, restore, toast])

  // Hiding only affects this account; the exercise stays for everyone else.
  const hideFromLibrary = useCallback(async (id: number) => {
    const ex = exercises.find(item => item.id === id)
    await hide(id)
    toast({
      title: ex ? `Hid “${ex.name}”` : 'Exercise hidden',
      description: 'Hidden from your library only. Show it again under the library’s hidden list.',
      tone: 'info',
      action: {
        label: 'Undo',
        onAction: () => {
          unhide(id).catch(e => toast({ title: 'Could not show that exercise again', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
        },
      },
    })
  }, [exercises, hide, unhide, toast])
  const slotsRef = useRef(slots)
  const daysRef = useRef(dayCompletions)
  useEffect(() => {
    slotsRef.current = slots
    daysRef.current = dayCompletions
  }, [slots, dayCompletions])

  const undo = useCallback((removed: typeof slots, dayWasDone: boolean) => {
    void restoreSlots(removed, dayWasDone)
      .then(() => toast({
        title: removed.length === 1 ? 'Exercise restored' : `${removed.length} exercises restored`,
        tone: 'success',
      }))
      .catch((e: unknown) => toast({ title: 'Could not restore', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
  }, [restoreSlots, toast])

  const removeSlotWithUndo = useCallback(async (id: number) => {
    const slot = slotsRef.current.find(s => s.id === id)
    const dayWasDone = slot
      ? daysRef.current.some(d => d.week_start === slot.week_start && d.weekday === slot.weekday && d.completed)
      : false
    const removed = await removeSlot(id)
    if (!removed || !slot) return
    toast({
      title: 'Exercise removed',
      description: `${slot.exercise.name} is off ${slot.weekday}.`,
      tone: 'info',
      action: { label: 'Undo', onAction: () => undo([slot], dayWasDone) },
    })
  }, [removeSlot, toast, undo])

  const clearDayWithUndo = useCallback(async (ws: string, weekday: Weekday) => {
    const removedSlots = slotsRef.current.filter(s => s.week_start === ws && s.weekday === weekday)
    const dayWasDone = daysRef.current.some(d => d.week_start === ws && d.weekday === weekday && d.completed)
    const cleared = await clearDay(ws, weekday)
    if (!cleared || removedSlots.length === 0) return
    toast({
      title: 'Day cleared',
      description: `${removedSlots.length} exercise${removedSlots.length === 1 ? '' : 's'} removed from ${weekday}.`,
      tone: 'info',
      action: { label: 'Undo', onAction: () => undo(removedSlots, dayWasDone) },
    })
  }, [clearDay, toast, undo])

  const retryWeek = useCallback(() => {
    if (planError) void refetchPlan()
    if (libError) void refetchLib()
  }, [planError, libError, refetchPlan, refetchLib])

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
    <div className={`wp-page fade-in wp-page--${detailOpen ? 'detail' : tab}`}>
      {detailOpen && selectedExercise ? (
        detailEditItem?.id === selectedExercise.id ? (
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <button onClick={() => setDetailEditItem(null)} className="exercise-detail-back" type="button">
              <Icon name="arrow-left" size={18} /> {selectedExercise.name}
            </button>
            <Card style={{ marginBottom: 14, borderColor: 'color-mix(in srgb, var(--blue) 35%, transparent)' }}>
              <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--blue)', marginBottom: 12, marginTop: 0 }}>
                <Icon name="edit" size={16} /> Edit: {selectedExercise.name}
              </h2>
              <ExerciseForm
                initial={selectedExercise}
                saving={libSaving}
                onSave={async (item) => {
                  await update(selectedExercise.id, item)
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
            backLabel={tab === 'plan' ? 'Week plan' : 'Library'}
            lastPerformed={lastPerformed}
            lastPerformedLoading={lastPerformedLoading}
            lastPerformedError={lastPerformedError}
            onBack={closeExercise}
            onEdit={() => setDetailEditItem(selectedExercise)}
            onDelete={async () => {
              await removeExercise(selectedExercise.id)
              closeExercise()
            }}
            onHide={async () => {
              await hideFromLibrary(selectedExercise.id)
              closeExercise()
            }}
            onPlan={handlePlanExercise}
            onPublish={selectedExercise.is_draft
              ? async () => {
                  const published = await publish(selectedExercise.id)
                  setDetailEditItem(null)
                  patchParams(p => { p.set('exercise', String(published.id)) })
                  toast({
                    title: `Published “${published.name}”`,
                    description: 'Everyone using trakio can now see it in the shared library.',
                    tone: 'success',
                  })
                }
              : undefined}
            onDiscard={selectedExercise.is_draft
              ? async () => {
                  await discard(selectedExercise.id)
                  closeExercise()
                  toast({ title: `Discarded “${selectedExercise.name}”`, tone: 'info' })
                }
              : undefined}
          />
        )
      ) : (
        <>
          {/* ── Page heading and sections ── */}
          <header className="wp-head">
            <div className="wp-head__copy">
              <h1 className="wp-title">Workout planner</h1>
              <p className="wp-sub">Shape the week, then work through one day at a time.</p>
            </div>
            <div
              role="tablist"
              aria-label="Workout planner sections"
              className="wp-tabs"
            >
              {TABS.map(([t, label, icon]) => (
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
                  className={tab === t ? 'wp-tab wp-tab--active' : 'wp-tab'}
                >
                  <Icon name={icon} size={17} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </header>

          <div
            id="workout-panel"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
            className="wp-panel"
          >
            {/* ── Overview tab ── */}
            {tab === 'overview' && <WorkoutCalendar />}

            {/* ── Week Plan ── */}
            {tab === 'plan' && (
              <div>
                <WeekPlanTab
                  weekStart={weekStart}
                  onWeekStartChange={setWeekStart}
                  selectedDay={selectedDay}
                  onSelectDay={setSelectedDay}
                  today={today as { weekStart: string; weekday: Weekday }}
                  slots={slots}
                  dayCompletions={dayCompletions}
                  exercises={exercises}
                  loading={planLoading || libLoading}
                  error={planError ?? libError}
                  saving={planSaving}
                  onRetry={retryWeek}
                  onAddSlot={addSlot}
                  onAddSlots={addSlots}
                  onCreateExercise={add}
                  onRollbackCreatedExercise={remove}
                  onToggleCompleted={toggleCompleted}
                  onMarkDayDone={markDayDone}
                  onRemoveSlot={removeSlotWithUndo}
                  onCopySlots={copySlots}
                  onClearDay={clearDayWithUndo}
                  onOpenExercise={openExercise}
                />
              </div>
            )}

            {/* ── Strength ── */}
            {tab === 'strength' && (
              <Suspense fallback={
                <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                  Loading strength workouts…
                </div>
              }>
                <StrengthHome embedded />
              </Suspense>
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
                    <span className="lib-alert"><Icon name="alert" size={15} /> {libError}</span>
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
                    onRemove={removeExercise}
                    onHide={hideFromLibrary}
                    hiddenItems={hiddenExercises}
                    onUnhide={unhide}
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
