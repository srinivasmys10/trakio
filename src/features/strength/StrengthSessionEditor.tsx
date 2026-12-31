import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useAuth } from '../../hooks/useAuth'
import { useUnits } from '../../hooks/useUnits'
import {
  formatDateMedium, isValidISODate, localISO, mondayOf, parseISO, weekdayName, weekdayToDate,
} from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { loadExerciseLibrary } from '../../lib/exerciseLibrary'
import { loadWeekWorkout, setDayCompletion, setWorkoutSlotsCompleted } from '../../lib/workoutPlan'
import {
  DEFAULT_REST_SEC, STRENGTH_LIMITS, createEmptySession, emptySet, finalizeStrengthSession,
  formatClock, formatDuration, deviceTimezone, localISODate, newStrengthExercise,
  parseRepsHint, parseSetsHint, reindexSession, sanitizeSession, validateStrengthSessionInput,
} from '../../lib/strengthModel'
import { loadStrengthSession, saveStrengthSession } from '../../lib/strengthSessions'
import { loadProgressionRules } from '../../lib/progressionRules'
import { loadStrengthSessions } from '../../lib/strengthSessions'
import { suggestProgression } from '../../lib/progression'
import { previousExerciseHint } from '../../lib/strengthStats'
import { createSessionFromPlanSlots, createSessionFromTemplate, expandWorkoutTemplate } from '../../lib/workoutTemplates'
import { getStrengthTemplate } from '../../data/strengthTemplates'
import { deleteStrengthDraft, readStrengthDraft, saveStrengthDraft, type StrengthDraft } from '../../lib/offline/strengthDraftStore'
import { formatSetSummary, formatWeightKg, weightInputFromKg, parseWeightInput } from '../../lib/strengthFormat'
import { RestTimerBar } from './RestTimer'
import { useRestTimer } from './useRestTimer'
import {
  WEEKDAYS, type ExerciseLibraryItem, type ProgressionRule, type StrengthExercise, type StrengthSession,
  type StrengthSessionInput, type StrengthSet, type StrengthSetKind, type Weekday,
} from '../../types'
import './strength.css'

const SET_KIND_LABELS: Record<StrengthSetKind, string> = {
  working: 'Working',
  warmup: 'Warm-up',
  drop: 'Drop',
  failure: 'Failure',
}

const RPE_OPTIONS = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]

interface DraftMeta {
  startedAtWall: number
  timezone: string
  localDate: string
}

type Phase = 'loading' | 'resume' | 'editing' | 'saving' | 'done' | 'missing'

function cloneSession(session: StrengthSessionInput): StrengthSessionInput {
  return {
    ...session,
    exercises: session.exercises.map(ex => ({ ...ex, sets: ex.sets.map(set => ({ ...set })) })),
  }
}

function isWeekday(value: string | null): value is Weekday {
  return value !== null && (WEEKDAYS as readonly string[]).includes(value)
}

export default function StrengthSessionEditor() {
  const { id: routeId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const units = useUnits()
  const userId = user?.id ?? null
  const editingExisting = Boolean(routeId)

  const templateId = searchParams.get('template')
  const dayWeekStart = searchParams.get('day')
  const dayWeekdayRaw = searchParams.get('weekday')
  const resumeRequested = searchParams.get('resume') === '1'

  const [phase, setPhase] = useState<Phase>('loading')
  const [session, setSession] = useState<StrengthSessionInput | null>(null)
  const [meta, setMeta] = useState<DraftMeta | null>(null)
  const [existingDraft, setExistingDraft] = useState<StrengthDraft | null>(null)
  const [originDay, setOriginDay] = useState<{ weekStart: string; weekday: Weekday } | null>(null)
  const [startupNotice, setStartupNotice] = useState('')
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [library, setLibrary] = useState<ExerciseLibraryItem[]>([])
  const [history, setHistory] = useState<StrengthSession[]>([])
  const [rules, setRules] = useState<ProgressionRule[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [completedSetIds, setCompletedSetIds] = useState<Set<string>>(new Set())
  const [completedSession, setCompletedSession] = useState<{ id: string; name: string; localDate: string } | null>(null)
  const [plannerPromptState, setPlannerPromptState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [nowTick, setNowTick] = useState(() => Date.now())

  const sessionRef = useRef<StrengthSessionInput | null>(null)
  const metaRef = useRef<DraftMeta | null>(null)
  const originDayRef = useRef<{ weekStart: string; weekday: Weekday } | null>(null)
  const userRef = useRef<string | null>(userId)
  userRef.current = userId
  const activeDraftRef = useRef(false)
  const dirtyRef = useRef(false)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const timer = useRestTimer()

  const persistDraft = useCallback(() => {
    const uid = userRef.current
    const current = sessionRef.current
    const info = metaRef.current
    if (!uid || !current || !info || !activeDraftRef.current) return
    const origin = originDayRef.current
    void saveStrengthDraft(uid, {
      id: current.id,
      startedAtWall: info.startedAtWall,
      timezone: info.timezone,
      localDate: info.localDate,
      session: current,
      ...(origin ? { originWeekStart: origin.weekStart, originWeekday: origin.weekday } : {}),
    }).catch(() => undefined)
  }, [])

  const updateOriginDay = useCallback((next: { weekStart: string; weekday: Weekday } | null) => {
    originDayRef.current = next
    setOriginDay(next)
  }, [])

  const flushDraft = useCallback(() => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current)
      draftTimerRef.current = null
    }
    if (!dirtyRef.current) return
    dirtyRef.current = false
    persistDraft()
  }, [persistDraft])

  const scheduleDraft = useCallback(() => {
    if (!activeDraftRef.current) return
    dirtyRef.current = true
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null
      if (!dirtyRef.current) return
      dirtyRef.current = false
      persistDraft()
    }, 350)
  }, [persistDraft])

  const enterEditing = useCallback((next: StrengthSessionInput, nextMeta: DraftMeta, draftActive: boolean) => {
    sessionRef.current = next
    metaRef.current = nextMeta
    activeDraftRef.current = draftActive
    dirtyRef.current = false
    setSession(next)
    setMeta(nextMeta)
    setPhase('editing')
  }, [])

  const buildNewSession = useCallback(async (): Promise<{
    session: StrengthSessionInput
    meta: DraftMeta
    origin: { weekStart: string; weekday: Weekday } | null
    notice: string
  } | null> => {
    const now = new Date()
    const baseMeta: DraftMeta = {
      startedAtWall: now.getTime(),
      timezone: deviceTimezone(),
      localDate: localISODate(now),
    }
    if (templateId) {
      const template = getStrengthTemplate(templateId)
      if (!template) {
        setError('That workout template was not found.')
        return null
      }
      const lib = await loadExerciseLibrary().catch(() => [] as ExerciseLibraryItem[])
      const expansion = expandWorkoutTemplate(template, lib)
      const { session: created } = { session: createSessionFromTemplate(template, expansion.matched, { now }) }
      const notice = expansion.unmatched.length > 0
        ? `${expansion.unmatched.length} template exercise${expansion.unmatched.length === 1 ? '' : 's'} not in your library: ${expansion.unmatched.map(item => item.name).join(', ')}.`
        : ''
      return { session: created, meta: baseMeta, origin: null, notice }
    }
    if (dayWeekStart && isWeekday(dayWeekdayRaw) && isValidISODate(dayWeekStart)) {
      const slots = await loadWeekWorkout(dayWeekStart)
      const daySlots = slots.filter(slot => slot.weekday === dayWeekdayRaw)
      // A session launched from a planned day belongs to that calendar day,
      // so both the draft and the saved workout appear on the same planner day
      // and heatmap date. The session payload's localDate must match its meta.
      const targetMeta = { ...baseMeta, localDate: weekdayToDate(dayWeekStart, dayWeekdayRaw) }
      const { session: created, skippedDraftExercises } = createSessionFromPlanSlots(daySlots, dayWeekdayRaw, {
        now,
        localDate: targetMeta.localDate,
      })
      const notice = skippedDraftExercises.length > 0
        ? `Skipped unpublished draft exercise${skippedDraftExercises.length === 1 ? '' : 's'}: ${skippedDraftExercises.join(', ')}.`
        : daySlots.length === 0
          ? 'No planned exercises found for that day — starting a blank workout.'
          : ''
      return {
        session: created,
        meta: targetMeta,
        origin: { weekStart: dayWeekStart, weekday: dayWeekdayRaw },
        notice,
      }
    }
    return { session: createEmptySession({ now }), meta: baseMeta, origin: null, notice: '' }
  }, [templateId, dayWeekStart, dayWeekdayRaw])

  const startNewFromQuery = useCallback(async () => {
    const built = await buildNewSession()
    if (!built) {
      setPhase('missing')
      return
    }
    updateOriginDay(built.origin)
    setStartupNotice(built.notice)
    enterEditing(built.session, built.meta, true)
    // Persist the initial draft so a reload can resume it immediately.
    const uid = userRef.current
    if (uid) {
      await saveStrengthDraft(uid, {
        id: built.session.id,
        startedAtWall: built.meta.startedAtWall,
        timezone: built.meta.timezone,
        localDate: built.meta.localDate,
        session: built.session,
        ...(built.origin ? { originWeekStart: built.origin.weekStart, originWeekday: built.origin.weekday } : {}),
      }).catch(() => undefined)
    }
  }, [buildNewSession, enterEditing, updateOriginDay])

  // Load the session/draft once per mount. StrictMode's dev-only mount/unmount
  // cycle cancels the first pass, so the second pass must still run.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      // Support data for progression hints and the exercise picker; failures are non-fatal.
      void loadExerciseLibrary().then(items => { if (!cancelled) setLibrary(items) }).catch(() => undefined)
      void loadStrengthSessions().then(items => { if (!cancelled) setHistory(items) }).catch(() => undefined)
      void loadProgressionRules().then(items => { if (!cancelled) setRules(items) }).catch(() => undefined)

      if (routeId) {
        try {
          const loaded = await loadStrengthSession(routeId)
          if (cancelled) return
          if (!loaded) {
            setError('Workout not found or it may have been deleted on another device.')
            setPhase('missing')
            return
          }
          const { pending: _pending, updatedAt: _updatedAt, ...input } = loaded
          void _pending
          void _updatedAt
          const startedAtWall = Date.parse(input.startedAt)
          enterEditing(cloneSession(input), {
            startedAtWall: Number.isFinite(startedAtWall) ? startedAtWall : Date.now(),
            timezone: input.timezone,
            localDate: input.localDate,
          }, false)
        } catch (e: unknown) {
          if (cancelled) return
          setError(toErrorMessage(e, 'Could not load that workout. Please try again.'))
          setPhase('missing')
        }
        return
      }

      const draft = userId ? await readStrengthDraft(userId) : null
      if (cancelled) return
      if (draft) {
        if (resumeRequested) {
          const existing = draft.session
          updateOriginDay(draft.originWeekStart && draft.originWeekday
            ? { weekStart: draft.originWeekStart, weekday: draft.originWeekday }
            : null)
          enterEditing({ ...cloneSession(existing), localDate: draft.localDate }, {
            startedAtWall: draft.startedAtWall,
            timezone: draft.timezone,
            localDate: draft.localDate,
          }, true)
        } else {
          setExistingDraft(draft)
          setPhase('resume')
        }
        return
      }
      await startNewFromQuery()
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onPageHide = () => flushDraft()
    const onVisibility = () => { if (document.visibilityState === 'hidden') flushDraft() }
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibility)
      flushDraft()
    }
  }, [flushDraft])

  useEffect(() => {
    if (phase !== 'editing') return
    const id = setInterval(() => setNowTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [phase])

  const applySession = useCallback((updater: (current: StrengthSessionInput) => StrengthSessionInput) => {
    const current = sessionRef.current
    if (!current) return
    const next = updater(current)
    sessionRef.current = next
    setSession(next)
    scheduleDraft()
  }, [scheduleDraft])

  const reindex = (next: StrengthSessionInput): StrengthSessionInput => reindexSession(next)

  const addExercise = (exercise: ExerciseLibraryItem) => {
    if (!exercise || exercise.id <= 0) return
    applySession(current => {
      if (current.exercises.length >= STRENGTH_LIMITS.maxExercises) return current
      const created = newStrengthExercise(
        exercise.id,
        exercise.name,
        current.exercises.length,
        {
          sets: parseSetsHint(exercise.default_sets, 3),
          reps: parseRepsHint(exercise.default_reps, 8),
          restSec: null,
        },
      )
      return reindex({ ...current, exercises: [...current.exercises, created] })
    })
    setPickerOpen(false)
    setPickerQuery('')
  }

  const removeExercise = (exerciseId: string) => {
    applySession(current => reindex({
      ...current,
      exercises: current.exercises.filter(ex => ex.id !== exerciseId),
    }))
  }

  const moveExercise = (exerciseId: string, direction: -1 | 1) => {
    applySession(current => {
      const index = current.exercises.findIndex(ex => ex.id === exerciseId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= current.exercises.length) return current
      const next = [...current.exercises]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return reindex({ ...current, exercises: next })
    })
  }

  const updateExercise = (exerciseId: string, patch: Partial<StrengthExercise>) => {
    applySession(current => ({
      ...current,
      exercises: current.exercises.map(ex => ex.id === exerciseId ? { ...ex, ...patch } : ex),
    }))
  }

  const addSet = (exerciseId: string) => {
    applySession(current => reindex({
      ...current,
      exercises: current.exercises.map(ex => {
        if (ex.id !== exerciseId) return ex
        if (ex.sets.length >= STRENGTH_LIMITS.maxSetsPerExercise) return ex
        const previous = ex.sets[ex.sets.length - 1]
        const nextSet: StrengthSet = {
          ...emptySet(ex.sets.length),
          reps: previous?.reps ?? 8,
          weightKg: previous?.weightKg ?? null,
        }
        return { ...ex, sets: [...ex.sets, nextSet] }
      }),
    }))
  }

  const removeSet = (exerciseId: string, setId: string) => {
    applySession(current => reindex({
      ...current,
      exercises: current.exercises.map(ex => ex.id === exerciseId
        ? { ...ex, sets: ex.sets.filter(set => set.id !== setId) }
        : ex),
    }))
    setCompletedSetIds(prev => {
      if (!prev.has(setId)) return prev
      const next = new Set(prev)
      next.delete(setId)
      return next
    })
  }

  const updateSet = (exerciseId: string, setId: string, patch: Partial<StrengthSet>) => {
    applySession(current => ({
      ...current,
      exercises: current.exercises.map(ex => ex.id === exerciseId
        ? { ...ex, sets: ex.sets.map(set => set.id === setId ? { ...set, ...patch } : set) }
        : ex),
    }))
  }

  const logSet = (exercise: StrengthExercise, set: StrengthSet) => {
    setCompletedSetIds(prev => new Set(prev).add(set.id))
    timer.start(exercise.restSec ?? DEFAULT_REST_SEC)
  }

  const applyPreviousSets = (exerciseId: string, previousSets: Array<{ reps: number | null; weightKg: number | null }>) => {
    const usable = previousSets.slice(0, STRENGTH_LIMITS.maxSetsPerExercise)
    if (usable.length === 0) return
    applySession(current => reindex({
      ...current,
      exercises: current.exercises.map(ex => {
        if (ex.id !== exerciseId) return ex
        return {
          ...ex,
          sets: usable.map((previous, index) => ({
            ...emptySet(index),
            reps: previous.reps,
            weightKg: previous.weightKg,
          })),
        }
      }),
    }))
  }

  const applyProgressionSuggestion = (exerciseId: string, suggestion: NonNullable<ReturnType<typeof suggestProgression>>) => {
    applySession(current => reindex({
      ...current,
      exercises: current.exercises.map(ex => {
        if (ex.id !== exerciseId) return ex
        const count = Math.min(STRENGTH_LIMITS.maxSetsPerExercise, suggestion.suggestedSets)
        return {
          ...ex,
          sets: Array.from({ length: count }, (_, index) => ({
            ...emptySet(index),
            reps: suggestion.suggestedReps,
            weightKg: suggestion.suggestedWeightKg,
          })),
        }
      }),
    }))
  }

  const resumeDraft = () => {
    if (!existingDraft) return
    updateOriginDay(existingDraft.originWeekStart && existingDraft.originWeekday
      ? { weekStart: existingDraft.originWeekStart, weekday: existingDraft.originWeekday }
      : null)
    enterEditing({ ...cloneSession(existingDraft.session), localDate: existingDraft.localDate }, {
      startedAtWall: existingDraft.startedAtWall,
      timezone: existingDraft.timezone,
      localDate: existingDraft.localDate,
    }, true)
  }

  const discardDraftAndStart = async () => {
    if (userId) await deleteStrengthDraft(userId).catch(() => undefined)
    setExistingDraft(null)
    timer.reset()
    await startNewFromQuery()
  }

  const handleFinish = async () => {
    const current = sessionRef.current
    const info = metaRef.current
    if (!current || !info) return
    setFormError('')
    const sanitized = sanitizeSession(current)
    if (sanitized.exercises.some(ex => ex.exerciseId <= 0)) {
      setFormError('Publish or remove draft exercises before finishing this workout.')
      return
    }
    const finalized = editingExisting
      ? { ...sanitized, clientUpdatedAt: new Date().toISOString() }
      : finalizeStrengthSession(sanitized, { startedAtWall: info.startedAtWall, now: new Date() })
    const validation = validateStrengthSessionInput(finalized)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setPhase('saving')
    try {
      await saveStrengthSession(finalized)
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current)
        draftTimerRef.current = null
      }
      if (!editingExisting && userId) await deleteStrengthDraft(userId).catch(() => undefined)
      activeDraftRef.current = false
      dirtyRef.current = false
      timer.reset()
      setCompletedSession({ id: finalized.id, name: finalized.name, localDate: finalized.localDate })
      setPhase('done')
    } catch (e: unknown) {
      // Saving did not complete (and the local draft is still active); keep
      // autosaving so the session is not lost if the tab reloads.
      setFormError(toErrorMessage(e, 'Could not save your workout. Please try again.'))
      setPhase('editing')
    } finally {
      setSaving(false)
    }
  }

  // The optional planner prompt targets the day the session belongs to. For a
  // planner-origin draft that is its captured origin; for standalone or edited
  // sessions it follows the saved localDate instead of assuming today.
  const plannerTarget = originDay ?? (() => {
    const targetDate = completedSession?.localDate ?? meta?.localDate ?? localISODate(new Date())
    const parsed = parseISO(targetDate)
    return {
      weekStart: localISO(mondayOf(parsed)),
      weekday: weekdayName(parsed) as Weekday,
    }
  })()

  const clearPlannedDay = async () => {
    setPlannerPromptState('saving')
    try {
      const slots = await loadWeekWorkout(plannerTarget.weekStart)
      const ids = slots.filter(slot => slot.weekday === plannerTarget.weekday).map(slot => slot.id)
      if (ids.length > 0) await setWorkoutSlotsCompleted(ids, true)
      await setDayCompletion(plannerTarget.weekStart, plannerTarget.weekday, true)
      setPlannerPromptState('done')
    } catch {
      setPlannerPromptState('error')
    }
  }

  const filteredLibrary = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase()
    return library
      .filter(ex => ex.id > 0 && !ex.is_draft)
      .filter(ex => !q || ex.name.toLowerCase().includes(q) || (ex.aliases ?? []).some(alias => alias.toLowerCase().includes(q)))
      .slice(0, 60)
  }, [library, pickerQuery])

  const existingExerciseIds = useMemo(
    () => new Set((session?.exercises ?? []).map(ex => ex.exerciseId)),
    [session],
  )

  if (phase === 'loading') {
    return <div className="strength-page"><p className="strength-muted" role="status">Preparing workout…</p></div>
  }

  if (phase === 'missing') {
    return (
      <div className="strength-page">
        <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to Workout</Link>
        <div className="strength-error" role="alert"><Icon name="alert" size={16} /> {error || 'Workout not found.'}</div>
      </div>
    )
  }

  if (phase === 'resume' && existingDraft) {
    return (
      <div className="strength-page">
        <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to Workout</Link>
        <section className="strength-card strength-resume-card">
          <span className="strength-pending-pill"><Icon name="clock" size={12} /> Unfinished workout</span>
          <h1>{existingDraft.session.name}</h1>
          <p className="strength-muted">
            Started {formatDateMedium(existingDraft.localDate)} · {existingDraft.session.exercises.length} exercise{existingDraft.session.exercises.length === 1 ? '' : 's'}
            {' '}· saved on this device. Resume where you left off, or discard it to start fresh.
          </p>
          <div className="strength-inline-actions">
            <button type="button" className="strength-primary-btn" onClick={resumeDraft}>
              <Icon name="play" size={16} /> Resume workout
            </button>
            <button type="button" className="strength-danger-btn" onClick={() => void discardDraftAndStart()}>
              Discard &amp; start new
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (phase === 'done' && completedSession) {
    const completedDate = parseISO(completedSession.localDate)
    const completedWeekStart = localISO(mondayOf(completedDate))
    const completedWeekday = weekdayName(completedDate)
    return (
      <div className="strength-page">
        <section className="strength-card strength-done-card">
          <span className="strength-done-icon"><Icon name="check" size={28} /></span>
          <h1>Workout saved</h1>
          <p className="strength-muted">
            {completedSession.name} · {formatDateMedium(completedSession.localDate)}. It will appear on your planner day and heatmap
            {typeof navigator !== 'undefined' && navigator.onLine === false ? ', and sync when you’re back online.' : '.'}
          </p>
          <div className="strength-inline-actions">
            <Link
              to={`/workout?tab=plan&week=${completedWeekStart}&day=${completedWeekday}`}
              className="strength-primary-btn"
            >
              Open in week plan
            </Link>
            <Link to={`/strength/session/${completedSession.id}`} className="strength-secondary-btn">View workout</Link>
            <Link to="/workout?tab=strength" className="strength-secondary-btn">Back to Workout</Link>
            <Link to="/strength/start" className="strength-secondary-btn">Log another</Link>
          </div>
          <div className="strength-planner-prompt">
            {plannerPromptState === 'done' ? (
              <p className="strength-notice" role="status"><Icon name="check" size={16} /> Marked {plannerTarget.weekday}’s planned exercises complete.</p>
            ) : (
              <>
                <p>
                  Mark {plannerTarget.weekday}’s planned exercises complete in your planner?
                  <span className="strength-muted"> Only if you choose — your plan isn’t changed automatically.</span>
                </p>
                {plannerPromptState === 'error' && (
                  <p className="strength-error" role="alert"><Icon name="alert" size={15} /> Could not update the planner. Please try again.</p>
                )}
                <div className="strength-inline-actions">
                  <button type="button" className="strength-secondary-btn" onClick={() => void clearPlannedDay()} disabled={plannerPromptState === 'saving'}>
                    {plannerPromptState === 'saving' ? 'Updating…' : 'Mark planned day complete'}
                  </button>
                  <button type="button" className="strength-link-btn" onClick={() => setPlannerPromptState('done')}>Not now</button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    )
  }

  if (!session || !meta) return null

  const elapsedSec = Math.max(0, Math.floor((nowTick - meta.startedAtWall) / 1000))
  const totalSets = session.exercises.reduce((sum, ex) => sum + ex.sets.length, 0)
  const isDeload = session.isDeload

  return (
    <div className="strength-page strength-editor">
      <div className="strength-editor-top">
        <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Workout</Link>
        <span className="strength-editor-clock" aria-label={`Elapsed ${formatDuration(elapsedSec)}`}>
          <Icon name="clock" size={15} /> {formatClock(elapsedSec)}
        </span>
      </div>

      {startupNotice && (
        <div className="strength-notice" role="status"><Icon name="info" size={16} /> {startupNotice}</div>
      )}

      <section className="strength-card strength-editor-head">
        <div className="strength-field-row">
          <label className="strength-field">
            <span className="strength-field-label">Workout name</span>
            <input
              type="text"
              value={session.name}
              maxLength={STRENGTH_LIMITS.maxNameLength}
              onChange={e => applySession(current => ({ ...current, name: e.target.value }))}
              placeholder="Workout"
            />
          </label>
          <label className="strength-checkbox-field">
            <input
              type="checkbox"
              checked={session.isDeload}
              onChange={e => applySession(current => ({ ...current, isDeload: e.target.checked }))}
            />
            <span>
              <strong>Deload session</strong>
              <span className="strength-muted">Mark a lighter planned week</span>
            </span>
          </label>
        </div>
        <label className="strength-field">
          <span className="strength-field-label">Notes (optional)</span>
          <textarea
            value={session.notes ?? ''}
            rows={2}
            maxLength={STRENGTH_LIMITS.maxNotesLength}
            onChange={e => applySession(current => ({ ...current, notes: e.target.value || null }))}
            placeholder="How did it feel? Anything to remember for next time."
          />
        </label>
        {isDeload && <span className="strength-tag strength-tag--deload">Deload</span>}
      </section>

      <RestTimerBar timer={timer} />

      {session.exercises.length === 0 && (
        <section className="strength-card strength-empty">
          <p>No exercises yet.</p>
          <p className="strength-muted">Add an exercise from your library to start logging sets.</p>
        </section>
      )}

      {session.exercises.map((exercise, exerciseIndex) => {
        const rule = rules.find(item => item.exerciseId === exercise.exerciseId)
        const suggestion = suggestProgression(
          exercise.exerciseId,
          exercise.exerciseName,
          history,
          rule,
          { excludeSessionId: editingExisting ? session.id : undefined },
        )
        const previous = previousExerciseHint(
          history,
          exercise.exerciseId,
          editingExisting ? session.id : undefined,
        )
        const previousWorking = previous?.sets.filter(set => set.setKind === 'working') ?? []
        const previousPreview = previousWorking.slice(0, 4).map(set => formatSetSummary(set, units)).join(', ')
        return (
          <section key={exercise.id} className="strength-card strength-exercise-card" aria-label={exercise.exerciseName}>
            <div className="strength-exercise-head">
              <div>
                <h2 className="strength-exercise-title">{exercise.exerciseName}</h2>
                <span className="strength-muted">
                  {exercise.sets.length} set{exercise.sets.length === 1 ? '' : 's'}
                  {suggestion ? ` · ${suggestion.kind} rule` : ''}
                </span>
              </div>
              <div className="strength-exercise-actions">
                <button type="button" className="strength-icon-btn" onClick={() => moveExercise(exercise.id, -1)} disabled={exerciseIndex === 0} aria-label={`Move ${exercise.exerciseName} up`}>
                  <Icon name="chevron-up" size={16} />
                </button>
                <button type="button" className="strength-icon-btn" onClick={() => moveExercise(exercise.id, 1)} disabled={exerciseIndex === session.exercises.length - 1} aria-label={`Move ${exercise.exerciseName} down`}>
                  <Icon name="chevron-down" size={16} />
                </button>
                <button type="button" className="strength-icon-btn strength-icon-btn--danger" onClick={() => removeExercise(exercise.id)} aria-label={`Remove ${exercise.exerciseName}`}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>

            <div className="strength-exercise-meta">
              <label className="strength-field strength-rest-field">
                <span className="strength-field-label">Rest between sets (seconds)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={STRENGTH_LIMITS.maxRestSec}
                  step={5}
                  value={exercise.restSec ?? ''}
                  placeholder={String(DEFAULT_REST_SEC)}
                  onChange={e => {
                    const raw = e.target.value.trim()
                    if (!raw) {
                      updateExercise(exercise.id, { restSec: null })
                      return
                    }
                    const numeric = Number(raw)
                    if (Number.isFinite(numeric)) {
                      updateExercise(exercise.id, { restSec: Math.min(STRENGTH_LIMITS.maxRestSec, Math.max(0, Math.round(numeric))) })
                    }
                  }}
                />
                <span className="strength-field-hint">Default {DEFAULT_REST_SEC}s if left blank.</span>
              </label>
              <label className="strength-field strength-exercise-notes">
                <span className="strength-field-label">Exercise notes (optional)</span>
                <input
                  type="text"
                  value={exercise.notes ?? ''}
                  maxLength={STRENGTH_LIMITS.maxNotesLength}
                  onChange={e => updateExercise(exercise.id, { notes: e.target.value || null })}
                  placeholder="Tempo, setup, seat height…"
                />
              </label>
            </div>

            {previous && previousWorking.length > 0 && (
              <div className="strength-previous-hint">
                <p className="strength-muted">
                  Last on {formatDateMedium(previous.date)}: {previousPreview}
                  {previousWorking.length > 4 ? ` +${previousWorking.length - 4} more` : ''}
                  {previous.bestE1Rm !== null ? ` · best e1RM ${formatWeightKg(previous.bestE1Rm, units)}` : ''}
                </p>
                <button
                  type="button"
                  className="strength-link-btn"
                  onClick={() => applyPreviousSets(exercise.id, previousWorking)}
                >
                  Use previous sets
                </button>
              </div>
            )}

            {suggestion && (
              <div className="strength-suggestion">
                <div>
                  <strong><Icon name="target" size={15} /> Suggested next time</strong>
                  <span>{suggestion.nextTarget}</span>
                  <span className="strength-muted">{suggestion.rationale}</span>
                  {suggestion.suggestedDeload && <span className="strength-tag strength-tag--deload">Deload suggested · apply manually</span>}
                </div>
                <button type="button" className="strength-secondary-btn strength-small-btn" onClick={() => applyProgressionSuggestion(exercise.id, suggestion)}>
                  Apply
                </button>
              </div>
            )}

            <div className="strength-sets">
              <div className="strength-set-header" aria-hidden="true">
                <span>Set</span>
                <span>Weight ({units === 'imperial' ? 'lb' : 'kg'})</span>
                <span>Reps</span>
                <span>RPE</span>
                <span>Kind</span>
                <span />
              </div>
              {exercise.sets.map((set, setIndex) => {
                const done = completedSetIds.has(set.id)
                return (
                  <div key={set.id} className={`strength-set-row${done ? ' strength-set-row--done' : ''}`}>
                    <span className="strength-set-number">{setIndex + 1}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.5"
                      min={0}
                      aria-label={`${exercise.exerciseName} set ${setIndex + 1} weight`}
                      value={weightInputFromKg(set.weightKg, units)}
                      placeholder="BW"
                      onChange={e => updateSet(exercise.id, set.id, { weightKg: parseWeightInput(e.target.value, units) })}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={0}
                      max={STRENGTH_LIMITS.maxReps}
                      aria-label={`${exercise.exerciseName} set ${setIndex + 1} reps`}
                      value={set.reps ?? ''}
                      onChange={e => {
                        const raw = e.target.value.trim()
                        if (!raw) {
                          updateSet(exercise.id, set.id, { reps: null })
                          return
                        }
                        const numeric = Number(raw)
                        if (Number.isFinite(numeric)) {
                          updateSet(exercise.id, set.id, { reps: Math.min(STRENGTH_LIMITS.maxReps, Math.max(0, Math.round(numeric))) })
                        }
                      }}
                    />
                    <select
                      aria-label={`${exercise.exerciseName} set ${setIndex + 1} RPE`}
                      value={set.rpe ?? ''}
                      onChange={e => updateSet(exercise.id, set.id, { rpe: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">—</option>
                      {RPE_OPTIONS.map(value => <option key={value} value={value}>{value}</option>)}
                      {set.rpe !== null && !RPE_OPTIONS.includes(set.rpe) && <option value={set.rpe}>{set.rpe}</option>}
                    </select>
                    <select
                      aria-label={`${exercise.exerciseName} set ${setIndex + 1} kind`}
                      value={set.setKind}
                      onChange={e => updateSet(exercise.id, set.id, { setKind: e.target.value as StrengthSetKind })}
                    >
                      {(Object.keys(SET_KIND_LABELS) as StrengthSetKind[]).map(kind => (
                        <option key={kind} value={kind}>{SET_KIND_LABELS[kind]}</option>
                      ))}
                    </select>
                    <span className="strength-set-actions">
                      <button
                        type="button"
                        className={`strength-log-set-btn${done ? ' strength-log-set-btn--done' : ''}`}
                        aria-label={`Log ${exercise.exerciseName} set ${setIndex + 1} and start rest`}
                        aria-pressed={done}
                        onClick={() => logSet(exercise, set)}
                      >
                        <Icon name={done ? 'check' : 'clock'} size={15} />
                      </button>
                      <button
                        type="button"
                        className="strength-icon-btn strength-icon-btn--small"
                        aria-label={`Remove set ${setIndex + 1}`}
                        onClick={() => removeSet(exercise.id, set.id)}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </span>
                    <input
                      type="text"
                      className="strength-set-note"
                      aria-label={`${exercise.exerciseName} set ${setIndex + 1} note`}
                      placeholder="Set note (optional)"
                      maxLength={STRENGTH_LIMITS.maxSetNoteLength}
                      value={set.note ?? ''}
                      onChange={e => updateSet(exercise.id, set.id, { note: e.target.value || null })}
                    />
                  </div>
                )
              })}
              <button
                type="button"
                className="strength-add-set-btn"
                onClick={() => addSet(exercise.id)}
                disabled={exercise.sets.length >= STRENGTH_LIMITS.maxSetsPerExercise}
              >
                <Icon name="plus" size={15} /> Add set
              </button>
            </div>
          </section>
        )
      })}

      {pickerOpen ? (
        <section className="strength-card strength-picker" aria-label="Add exercise">
          <div className="strength-card-head">
            <h2 className="strength-card-title"><Icon name="search" size={17} /> Add exercise</h2>
            <button type="button" className="strength-link-btn" onClick={() => { setPickerOpen(false); setPickerQuery('') }}>Close</button>
          </div>
          <input
            type="search"
            className="strength-search"
            value={pickerQuery}
            onChange={e => setPickerQuery(e.target.value)}
            placeholder="Search your library…"
            autoFocus
            aria-label="Search exercises"
          />
          {library.filter(ex => ex.id > 0 && !ex.is_draft).length === 0 ? (
            <p className="strength-muted">
              No published exercises in your library yet. Add one in the <Link to="/workout?tab=library">planner library</Link>.
            </p>
          ) : filteredLibrary.length === 0 ? (
            <p className="strength-muted">No exercises match “{pickerQuery}”.</p>
          ) : (
            <ul className="strength-picker-list">
              {filteredLibrary.map(ex => {
                const already = existingExerciseIds.has(ex.id)
                return (
                  <li key={ex.id}>
                    <button type="button" className="strength-picker-item" onClick={() => addExercise(ex)}>
                      <span>{ex.name}</span>
                      <span className="strength-muted">{ex.default_sets} × {ex.default_reps}{already ? ' · already added' : ''}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : (
        <button type="button" className="strength-add-exercise-btn" onClick={() => setPickerOpen(true)}>
          <Icon name="plus" size={18} /> Add exercise
        </button>
      )}

      {formError && (
        <p className="strength-error" role="alert"><Icon name="alert" size={15} /> {formError}</p>
      )}

      <div className="strength-editor-footer">
        <span className="strength-muted">
          {session.exercises.length} exercise{session.exercises.length === 1 ? '' : 's'} · {totalSets} set{totalSets === 1 ? '' : 's'} · Draft saved on this device
        </span>
        <div className="strength-inline-actions">
          <button type="button" className="strength-secondary-btn" onClick={() => navigate('/workout?tab=strength')} disabled={saving}>
            Back
          </button>
          <button type="button" className="strength-primary-btn" onClick={() => void handleFinish()} disabled={saving || phase === 'saving'}>
            <Icon name="check" size={17} /> {saving ? 'Saving…' : editingExisting ? 'Save changes' : 'Finish workout'}
          </button>
        </div>
      </div>
    </div>
  )
}
