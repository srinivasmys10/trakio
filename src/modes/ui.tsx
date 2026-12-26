import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import BodyDiagram from '../features/library/BodyDiagram'
import { useExerciseLibrary } from '../hooks/useExerciseLibrary'
import { BUILD_FOCUSES, buildWorkout, daysAgo, newBuildSeed, type BuildFocusId } from '../lib/workoutBuilder'
import { useRecentlyDone } from '../hooks/useRecentlyDone'
import { deleteExercise, discardLibraryDraft, publishLibraryDraft, restoreExercise } from '../lib/exerciseLibrary'
import { hideExercise, unhideExercise } from '../lib/hiddenExercises'
import WeekBuilder from '../features/workout/WeekBuilder'
import ExerciseScanPanel from '../components/ExerciseScanPanel'
import type { Weekday } from '../types'
import { formatPace, paceSecondsPerKm, validateRunLogInput } from '../lib/runLogs'
import { toErrorMessage } from '../lib/errors'
import { useToast } from '../components/toastContext'
import { useMode } from './ModeContext'
import { entryLine, toModeExercise, type ModeExercise, type RunPlan, type WeekPlan } from './data'
import { runDetailPath } from '../features/running/history'
import { withModeQuery } from '../features/running/modeQuery'
import { startOptions, type RunningPlanTemplate } from '../data/runningPlans'
import { useStartChooser } from '../features/running/useStartChooser'
import RunStats from '../features/running/RunStats'
import type { FreeRun } from '../lib/running'
import { muscleName } from './muscles'
import { sessionTargets, type ModeRunSession } from './marathon'
import { cx, fmt, plural } from './format'

// ─── Mode dialog ─────────────────────────────────────────────────────────────
// A native <dialog> opened with showModal(): focus is trapped, Escape closes it
// and it stays inside the mode's root element, so the mode's scoped styles apply.
// Colours, fonts and shape come from the --md-* variables each mode sets.

export function ModeModal({
  open, onOpenChange, eyebrow, title, description, children, footer, size = 'md',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}) {
  if (!open) return null
  return (
    <OpenModal onClose={() => onOpenChange(false)} eyebrow={eyebrow} title={title} description={description} footer={footer} size={size}>
      {children}
    </OpenModal>
  )
}

function OpenModal({
  onClose, eyebrow, title, description, children, footer, size,
}: {
  onClose: () => void
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size: 'sm' | 'md' | 'lg'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  return (
    <dialog
      ref={ref}
      className={cx('md-panel', `md-panel--${size}`)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => { event.preventDefault(); closeRef.current() }}
      onClick={(event) => { if (event.target === event.currentTarget) closeRef.current() }}
    >
      <div className="md-inner">
        <div className="md-head">
          <div className="md-head__text">
            {eyebrow ? <span className="md-eyebrow">{eyebrow}</span> : null}
            <h2 id={titleId} className="md-title">{title}</h2>
            {description ? <p id={descId} className="md-desc">{description}</p> : null}
          </div>
          <button type="button" className="md-close" aria-label="Close dialog" onClick={() => closeRef.current()}>
            ×
          </button>
        </div>
        <div className="md-body">{children}</div>
        {footer ? <div className="md-foot">{footer}</div> : null}
      </div>
    </dialog>
  )
}

// ─── Exercise sheet ──────────────────────────────────────────────────────────

export function ExerciseDetailDialog({ exercise, onClose }: { exercise: ModeExercise | null; onClose: () => void }) {
  const { favourites, toggleFavourite } = useMode()
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  if (!exercise) return null
  const isFavourite = favourites.has(exercise.id)
  const isDraft = exercise.isDraft

  const publish = async () => {
    setPublishing(true)
    setPublishError(null)
    try {
      const published = await publishLibraryDraft(exercise.id)
      setConfirmPublish(false)
      onClose()
      toast({
        title: `Published “${published.name}”`,
        description: 'Everyone using trakio can now see it in the shared library.',
        tone: 'success',
      })
    } catch (e) {
      setPublishError(toErrorMessage(e, 'Could not publish this exercise.'))
    } finally {
      setPublishing(false)
    }
  }

  const discard = async () => {
    setDeleting(true)
    setPublishError(null)
    try {
      await discardLibraryDraft(exercise.id)
      onClose()
      toast({ title: `Discarded “${exercise.name}”`, description: 'The local draft was removed; the shared library was not changed.', tone: 'info' })
    } catch (e) {
      setPublishError(toErrorMessage(e, 'Could not discard this draft.'))
    } finally {
      setDeleting(false)
    }
  }

  // Only exercises you created can be deleted. Every library screen reloads on
  // its own; Undo puts the exercise back.
  const remove = async () => {
    setDeleting(true)
    try {
      await deleteExercise(exercise.id)
      onClose()
      toast({
        title: `Deleted “${exercise.name}”`,
        description: 'Removed from the library. Plans that already use it keep it.',
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            restoreExercise(exercise.id)
              .then(() => toast({ title: `Restored “${exercise.name}”`, tone: 'success' }))
              .catch(e => toast({ title: 'Could not restore that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
          },
        },
      })
    } catch (e) {
      toast({ title: 'Could not delete that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  // Exercises someone else created can be hidden from your library only.
  const hide = async () => {
    setDeleting(true)
    try {
      await hideExercise(exercise.id)
      onClose()
      toast({
        title: `Hid “${exercise.name}”`,
        description: 'Hidden from your library only. Others still see it.',
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            unhideExercise(exercise.id)
              .catch(e => toast({ title: 'Could not show that exercise again', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
          },
        },
      })
    } catch (e) {
      toast({ title: 'Could not hide that exercise', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }
  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow={exercise.typeLabel}
      title={exercise.name}
      description={exercise.muscleAreas.length ? exercise.muscleAreas.map(muscleName).join(' · ') : 'No impact areas tagged yet'}
      size="lg"
      footer={
        <>
          {isDraft ? (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void discard()}
              disabled={deleting || publishing}
              aria-label={`Discard draft ${exercise.name}`}
              data-testid="mode-draft-discard"
            >
              {deleting ? 'Discarding…' : 'Discard draft'}
            </button>
          ) : exercise.isOwner ? (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void remove()}
              disabled={deleting}
              aria-label={`Delete ${exercise.name} from the library`}
              data-testid="mode-exercise-delete"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          ) : (
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => void hide()}
              disabled={deleting}
              aria-label={`Hide ${exercise.name} from my library`}
              data-testid="mode-exercise-hide"
            >
              {deleting ? 'Hiding…' : 'Hide from my library'}
            </button>
          )}
          {isDraft && (
            <button
              type="button"
              className="md-btn"
              onClick={() => { setConfirmPublish(true); setPublishError(null) }}
              disabled={deleting || publishing}
              aria-haspopup="dialog"
              aria-expanded={confirmPublish}
              data-testid="mode-draft-publish-open"
            >
              Publish
            </button>
          )}
          <button
            type="button"
            className="md-btn md-btn--ghost"
            aria-pressed={isFavourite}
            onClick={() => toggleFavourite(exercise.id)}
          >
            {isFavourite ? '★ Favourite' : '☆ Add to favourites'}
          </button>
          <button type="button" className="md-btn" onClick={onClose}>Close</button>
        </>
      }
    >
      {isDraft && (
        <div className="md-draft-banner" role="note">
          <b>Local draft</b> — saved only on this device. Publish it to the shared library when you’re online; everyone will be able to see and plan it.
        </div>
      )}
      {confirmPublish && isDraft && (
        <div
          className="md-draft-confirm"
          role="alertdialog"
          aria-labelledby="md-draft-confirm-title"
          aria-describedby="md-draft-confirm-desc"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setConfirmPublish(false)
            }
          }}
        >
          <h3 id="md-draft-confirm-title" className="md-subtitle">Publish “{exercise.name}” to the shared library?</h3>
          <p id="md-draft-confirm-desc" className="md-note">
            This needs an internet connection. Once published, everyone using trakio can see and plan this exercise.
          </p>
          {publishError ? <p className="md-error" role="alert">⚠ {publishError}</p> : null}
          <div className="md-draft-confirm__actions">
            <button
              type="button"
              className="md-btn"
              onClick={() => void publish()}
              disabled={publishing}
              data-testid="mode-draft-publish-confirm"
            >
              {publishing ? 'Publishing…' : 'Yes, publish'}
            </button>
            <button
              type="button"
              className="md-btn md-btn--ghost"
              onClick={() => setConfirmPublish(false)}
              disabled={publishing}
            >
              Not now
            </button>
          </div>
        </div>
      )}
      <div className="md-detail">
        <div className="md-detail__figure">
          <BodyDiagram areas={exercise.muscleAreas} />
        </div>
        <div>
          <p className="md-detail__dose">
            Default {exercise.defaultSets} × {exercise.defaultReps}
          </p>
          <h3 className="md-subtitle">How to do it</h3>
          <ol className="md-steps">
            {exercise.steps.map((step, index) => (
              <li key={`${index}-${step.slice(0, 20)}`}>{step}</li>
            ))}
          </ol>
        </div>
      </div>
    </ModeModal>
  )
}

// ─── Build a day ─────────────────────────────────────────────────────────────

export function BuildDayDialog({ plan, date, onClose }: { plan: WeekPlan; date: string | null; onClose: () => void }) {
  if (!date) return null
  return <BuildDayContent plan={plan} date={date} onClose={onClose} />
}

function BuildDayContent({ plan, date, onClose }: { plan: WeekPlan; date: string; onClose: () => void }) {
  const toast = useToast()
  const { favourites, userId, today } = useMode()
  const library = useExerciseLibrary()
  const recentlyDone = useRecentlyDone(today)
  // A new seed each time the dialog opens, so repeated builds give different days.
  const [seed, setSeed] = useState(newBuildSeed)
  const [mode, setMode] = useState<'auto' | 'manual' | 'scan'>('auto')
  const [focus, setFocus] = useState<BuildFocusId>('full_body')
  const [count, setCount] = useState(BUILD_FOCUSES[0].limit)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const [scanBusy, setScanBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const day = plan.dayFor(date)
  const existingIds = useMemo(() => day.slots.map(slot => slot.exercise.id), [day.slots])
  const autoPicks = useMemo(
    () => buildWorkout(library.exercises, focus, { limit: count, existingIds, seed, recentlyDone }),
    [library.exercises, focus, count, existingIds, seed, recentlyDone],
  )
  const manualList = useMemo(() => {
    const q = query.trim().toLowerCase()
    return library.exercises
      .filter(ex => !existingIds.includes(ex.id))
      .filter(ex => !q || ex.name.toLowerCase().includes(q) || ex.impact_areas.some(a => a.toLowerCase().includes(q)))
      .map(ex => toModeExercise(ex, favourites, userId))
      .sort((a, b) => Number(b.isFavourite) - Number(a.isFavourite) || a.name.localeCompare(b.name))
      .slice(0, 60)
  }, [library.exercises, existingIds, query, favourites, userId])

  const ids = mode === 'auto' ? autoPicks.map(ex => ex.id) : picked
  const dayLabel = fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })

  const submit = async () => {
    if (ids.length === 0 || saving) return
    setSaving(true)
    setError(null)
    try {
      const added = await plan.addMany(date, ids)
      if (added === 0) {
        setError('Nothing was added. Another change may still be saving, so try again.')
        return
      }
      toast({ title: `${added} exercise${added === 1 ? '' : 's'} added`, description: `${dayLabel} is ready.`, tone: 'success' })
      onClose()
    } catch (e) {
      setError(toErrorMessage(e, 'Could not add the exercises.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next && !saving && !scanBusy) onClose() }}
      eyebrow="Build"
      title={`Build ${fmt(date, { weekday: 'long' })}`}
      description={
        mode === 'scan'
          ? `Scan a photo or paste a list, then review matches before adding to ${dayLabel}.`
          : day.slots.length ? `${day.slots.length} already planned on ${dayLabel}.` : `Pick a focus and we’ll fill ${dayLabel}, or choose each exercise.`
      }
      size={mode === 'scan' ? 'lg' : 'md'}
      footer={mode === 'scan' ? undefined : (
        <>
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="md-btn" onClick={() => void submit()} disabled={saving || ids.length === 0} data-testid="mode-build-submit">
            {saving ? 'Adding…' : `Add ${ids.length || ''}`.trim()}
          </button>
        </>
      )}
    >
      <div className={cx('md-tabs', mode === 'scan' && 'md-tabs--scan')} role="group" aria-label="Build mode">
        <button type="button" aria-pressed={mode === 'auto'} className={cx('md-tab', mode === 'auto' && 'is-on')} onClick={() => { setMode('auto'); setError(null) }} disabled={saving || scanBusy}>Auto-build</button>
        <button type="button" aria-pressed={mode === 'manual'} className={cx('md-tab', mode === 'manual' && 'is-on')} onClick={() => { setMode('manual'); setError(null) }} disabled={saving || scanBusy}>Pick manually</button>
        <button type="button" aria-pressed={mode === 'scan'} className={cx('md-tab', mode === 'scan' && 'is-on')} onClick={() => { setMode('scan'); setError(null) }} disabled={saving || scanBusy}>Scan list</button>
      </div>

      {library.loading && library.exercises.length === 0 && mode !== 'scan' ? (
        <p className="md-note" role="status">Loading the library…</p>
      ) : mode === 'auto' ? (
        <>
          <p className="md-label">Focus</p>
          <div className="md-chips" role="group" aria-label="Focus">
            {BUILD_FOCUSES.map(f => (
              <button
                key={f.id}
                type="button"
                aria-pressed={focus === f.id}
                className={cx('md-chip', focus === f.id && 'is-on')}
                onClick={() => { setFocus(f.id); setCount(f.limit); setSeed(newBuildSeed()) }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="md-stepper">
            <label htmlFor="md-build-count" className="md-label">Number of exercises</label>
            <div className="md-stepper__controls">
              <button type="button" className="md-btn md-btn--ghost md-btn--icon" aria-label="Fewer exercises" onClick={() => setCount(c => Math.max(1, c - 1))} disabled={count <= 1}>−</button>
              <input
                id="md-build-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={12}
                value={count}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  if (Number.isFinite(value)) setCount(Math.min(12, Math.max(1, Math.round(value))))
                }}
              />
              <button type="button" className="md-btn md-btn--ghost md-btn--icon" aria-label="More exercises" onClick={() => setCount(c => Math.min(12, c + 1))} disabled={count >= 12}>+</button>
            </div>
          </div>
          {autoPicks.length === 0 ? (
            <p className="md-note">No exercises in the library match this focus yet.</p>
          ) : (
            <>
              <ul className="md-preview" aria-label="Exercises that will be added" aria-live="polite">
                {autoPicks.map(ex => {
                  const last = recentlyDone.get(ex.id)
                  return (
                    <li key={ex.id}>
                      {ex.name}
                      {last ? <small className="md-preview__recent"> · done {daysAgo(last, today) === 0 ? 'today' : `${daysAgo(last, today)}d ago`}</small> : null}
                    </li>
                  )
                })}
              </ul>
              <div className="md-preview-actions">
                <button type="button" className="md-btn md-btn--ghost md-btn--sm" onClick={() => setSeed(newBuildSeed())} data-testid="mode-build-shuffle">
                  Shuffle
                </button>
                <span className="md-note">Exercises done in the last week go last.</span>
              </div>
            </>
          )}
        </>
      ) : mode === 'manual' ? (
        <>
          <label className="md-field">
            <span>Search</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or muscle…" />
          </label>
          <ul className="md-pick-list" aria-label="Exercises">
            {manualList.map(ex => {
              const on = picked.includes(ex.id)
              return (
                <li key={ex.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    className={cx('md-pick', on && 'is-on')}
                    onClick={() => setPicked(current => on ? current.filter(id => id !== ex.id) : [...current, ex.id])}
                  >
                    <span className="md-pick__mark" aria-hidden="true">{on ? '✓' : '+'}</span>
                    <span className="md-pick__name">{ex.name}{ex.isFavourite ? ' ★' : ''}</span>
                    <small>{ex.typeLabel} · {ex.defaultSets}×{ex.defaultReps}</small>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <ExerciseScanPanel
          exercises={library.exercises}
          existingIds={existingIds}
          saving={saving || library.saving}
          onCreateExercise={library.add}
          onAdd={exerciseIds => plan.addMany(date, exerciseIds)}
          onRollbackCreatedExercise={library.remove}
          onCancel={onClose}
          onBusyChange={setScanBusy}
          onDone={({ added, created }) => {
            toast({
              title: `${added} exercise${added === 1 ? '' : 's'} added`,
              description: created > 0
                ? `${dayLabel} is ready · ${created} new in your library.`
                : `${dayLabel} is ready.`,
              tone: 'success',
            })
            onClose()
          }}
        />
      )}
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}

// ─── Run log ─────────────────────────────────────────────────────────────────

export function RunLogDialog({
  runs, session, onClose, eyebrow = 'Running',
}: {
  runs: RunPlan
  session: ModeRunSession | null
  onClose: () => void
  eyebrow?: string
}) {
  if (!session) return null
  return <RunLogContent key={session.date} runs={runs} session={session} onClose={onClose} eyebrow={eyebrow} />
}

function RunLogContent({ runs, session, onClose, eyebrow }: { runs: RunPlan; session: ModeRunSession; onClose: () => void; eyebrow: string }) {
  const log = runs.logFor(session.date)
  const done = runs.isDone(session.date)
  const [distanceKm, setDistanceKm] = useState(() => {
    const metres = log?.distanceM ?? (session.km ? session.km * 1000 : null)
    return metres !== null ? String(Math.round((metres / 1000) * 100) / 100) : ''
  })
  const [minutes, setMinutes] = useState(() => (typeof log?.durationS === 'number' ? String(Math.round((log.durationS / 60) * 10) / 10) : ''))
  const [notes, setNotes] = useState(log?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const preview = validateRunLogInput({ distanceKm, minutes, notes })
  const pace = preview.ok ? formatPace(paceSecondsPerKm(preview.value)) : ''

  const submit = async () => {
    const result = validateRunLogInput({ distanceKm, minutes, notes })
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    setWorking(true)
    try {
      await runs.logRun(session, result.value)
      onClose()
    } catch {
      setWorking(false)
    }
  }

  const remove = async () => {
    setWorking(true)
    try {
      await runs.removeLog(session)
      onClose()
    } catch {
      setWorking(false)
    }
  }

  const targets = sessionTargets(session)

  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next && !working) onClose() }}
      eyebrow={eyebrow}
      title={log ? 'Edit run log' : 'Log this run'}
      description={`${session.title} · ${fmt(session.date, { weekday: 'long', day: 'numeric', month: 'short' })}${targets ? ` · ${targets}` : ''}`}
      footer={
        <>
          {done ? (
            <button type="button" className="md-btn md-btn--ghost" onClick={() => void remove()} disabled={working}>
              {log ? 'Remove log' : 'Mark not done'}
            </button>
          ) : null}
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose} disabled={working}>Cancel</button>
          <button type="button" className="md-btn" onClick={() => void submit()} disabled={working} data-testid="mode-run-save">
            {working ? 'Saving…' : log ? 'Save changes' : 'Log run'}
          </button>
        </>
      }
    >
      {session.description ? <p className="md-note">{session.description}</p> : null}
      <div className="md-form-grid">
        <label className="md-field">
          <span>Distance (km)</span>
          <input inputMode="decimal" value={distanceKm} onChange={(event) => setDistanceKm(event.target.value)} placeholder="e.g. 12" />
        </label>
        <label className="md-field">
          <span>Duration (minutes)</span>
          <input inputMode="decimal" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="e.g. 65" />
        </label>
      </div>
      {pace ? <p className="md-note">Average pace {pace}{session.pace ? ` · target ${session.pace}` : ''}</p> : null}
      <label className="md-field md-field--full">
        <span>Notes (optional)</span>
        <textarea rows={3} value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder="Route, splits, how it felt…" />
      </label>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}

// ─── Small shared controls ───────────────────────────────────────────────────

export function ThemeButton({ className }: { className?: string }) {
  const { theme, toggleTheme } = useMode()
  return (
    <button
      type="button"
      className={className}
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
      title={theme === 'dark' ? 'Light reading' : 'Dark reading'}
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  )
}

// ─── Build my week ───────────────────────────────────────────────────────────

export function BuildWeekDialog({ plan, open, onClose }: { plan: WeekPlan; open: boolean; onClose: () => void }) {
  if (!open) return null
  return <BuildWeekContent key={plan.weekStart} plan={plan} onClose={onClose} />
}

function BuildWeekContent({ plan, onClose }: { plan: WeekPlan; onClose: () => void }) {
  const { today } = useMode()
  const library = useExerciseLibrary()
  const existingByDay = useMemo(() => {
    const map: Partial<Record<Weekday, number[]>> = {}
    for (const day of plan.days) map[day.weekday] = day.slots.map(slot => slot.exercise.id)
    return map
  }, [plan.days])

  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow={`Week of ${fmt(plan.weekStart, { day: 'numeric', month: 'short' })}`}
      title="Build my week"
      description="Give each day its own focus, check the picks, then add them all at once."
      size="lg"
    >
      {library.loading && library.exercises.length === 0 ? (
        <p className="md-note" role="status">Loading the library…</p>
      ) : (
        <WeekBuilder
          exercises={library.exercises}
          existingByDay={existingByDay}
          weekStart={plan.weekStart}
          today={today}
          saving={plan.saving}
          onAdd={plan.addWeek}
          onClose={onClose}
          hideTitle
        />
      )}
    </ModeModal>
  )
}

// ─── Log a run without a plan ────────────────────────────────────────────────

export function FreeRunDialog({ runs, open, run, onClose }: {
  runs: RunPlan
  open: boolean
  /** Pass a run to edit it. */
  run?: FreeRun | null
  onClose: () => void
}) {
  if (!open) return null
  return <FreeRunContent key={run?.ref ?? 'new'} runs={runs} run={run ?? null} onClose={onClose} />
}

function FreeRunContent({ runs, run, onClose }: { runs: RunPlan; run: FreeRun | null; onClose: () => void }) {
  const { today } = useMode()
  const [activityType, setActivityType] = useState(run?.activityType ?? 'run')
  const [date, setDate] = useState(run?.date ?? today)
  const [distanceKm, setDistanceKm] = useState(typeof run?.distanceM === 'number' ? String(Math.round(run.distanceM / 10) / 100) : '')
  const [minutes, setMinutes] = useState(typeof run?.durationS === 'number' ? String(Math.round((run.durationS / 60) * 10) / 10) : '')
  const [notes, setNotes] = useState(run?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const preview = validateRunLogInput({ distanceKm, minutes, notes })
  const pace = preview.ok ? formatPace(paceSecondsPerKm(preview.value)) : ''

  const submit = async () => {
    const result = validateRunLogInput({ distanceKm, minutes, notes })
    if (!result.ok) { setError(result.error); return }
    if (result.value.distanceM === null && result.value.durationS === null) { setError('Add a distance or a duration.'); return }
    if (!date || date > today) { setError('Choose today or an earlier date.'); return }
    setError(null)
    setWorking(true)
    try {
      await runs.logFreeRun({ activityType, date, ...result.value }, run?.id)
      onClose()
    } catch {
      setWorking(false)
    }
  }

  const noun = activityType === 'walk' ? 'Walk' : 'Run'

  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next && !working) onClose() }}
      eyebrow="Running"
      title={run ? `Edit ${noun.toLowerCase()}` : `Log a ${noun.toLowerCase()}`}
      description={`Any ${noun.toLowerCase()}, with or without a plan. It counts toward your activity and streak.`}
      footer={
        <>
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose} disabled={working}>Cancel</button>
          <button type="button" className="md-btn" onClick={() => void submit()} disabled={working} data-testid="mode-free-run-save">
            {working ? 'Saving…' : run ? 'Save changes' : `Log ${noun.toLowerCase()}`}
          </button>
        </>
      }
    >
      <div className="md-form-grid">
        {run === null && (
          <div className="md-field md-field--full" role="group" aria-label="Activity type">
            <span>Activity</span>
            <div className="md-choice">
              {(['run', 'walk'] as const).map(type => (
                <button
                  key={type}
                  type="button"
                  className={`md-btn${activityType === type ? '' : ' md-btn--ghost'}`}
                  aria-pressed={activityType === type}
                  onClick={() => setActivityType(type)}
                >
                  {type === 'run' ? '🏃 Run' : '🚶 Walk'}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="md-field">
          <span>Date</span>
          <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="md-field">
          <span>Distance (km)</span>
          <input inputMode="decimal" value={distanceKm} onChange={(event) => setDistanceKm(event.target.value)} placeholder="e.g. 5" />
        </label>
        <label className="md-field">
          <span>Duration (minutes)</span>
          <input inputMode="decimal" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="e.g. 28" />
        </label>
      </div>
      {pace ? <p className="md-note">Average pace {pace}</p> : null}
      <label className="md-field md-field--full">
        <span>Notes (optional)</span>
        <textarea rows={3} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Route, how it felt…" />
      </label>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}

// ─── Start a prebuilt plan ───────────────────────────────────────────────────

export function StartPlanDialog({ runs, planId, onClose }: { runs: RunPlan; planId: string | null; onClose: () => void }) {
  const template = runs.catalogue.find(plan => plan.id === planId) ?? null
  if (!template) return null
  return <StartPlanContent key={template.id} runs={runs} template={template} onClose={onClose} />
}

function StartPlanContent({ runs, template, onClose }: {
  runs: RunPlan
  template: RunningPlanTemplate
  onClose: () => void
}) {
  const { today } = useMode()
  const [working, setWorking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const chooser = useStartChooser(template, today)
  const fieldId = useId()
  const { thisWeek, nextWeek } = startOptions(today)
  const { choice } = chooser
  const day = (iso: string) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' })

  const start = async (startDate: string) => {
    setWorking(true)
    await runs.start(template.id, startDate)
    setWorking(false)
    onClose()
  }

  return (
    <ModeModal
      open
      onOpenChange={(next) => { if (!next && !working) onClose() }}
      eyebrow={`${template.goal} · ${template.weeks} weeks`}
      title={`Start ${template.name}`}
      description={runs.active ? `This replaces ${runs.planName}. Its progress is kept, but it stops showing as your plan.` : template.description}
      size="sm"
      footer={<button type="button" className="md-btn md-btn--ghost" onClick={onClose} disabled={working}>Cancel</button>}
    >
      <p className="md-label">Week 1 starts on</p>
      <div className="md-choice">
        <button type="button" className="md-btn" disabled={working} onClick={() => void start(thisWeek)}>
          This week · {day(thisWeek)}
        </button>
        <button type="button" className="md-btn md-btn--ghost" disabled={working} onClick={() => void start(nextWeek)}>
          Next week · {day(nextWeek)}
        </button>
        <button type="button" className="md-btn md-btn--ghost" aria-expanded={choosing} onClick={() => setChoosing(v => !v)}>
          Choose a date
        </button>
      </div>

      {choosing ? (
        <div className="md-start">
          <fieldset className="md-segment">
            <legend className="sr-only">Choose by</legend>
            {(['start', 'race'] as const).map(mode => (
              <label key={mode} className={cx(chooser.mode === mode && 'is-on')}>
                <input type="radio" name={`${fieldId}-mode`} checked={chooser.mode === mode} onChange={() => chooser.setMode(mode)} />
                <span>{mode === 'start' ? 'Start date' : template.hasRace ? 'Race date' : 'Finish date'}</span>
              </label>
            ))}
          </fieldset>
          <label className="md-field md-field--full">
            <span>{chooser.label}</span>
            <input
              type="date"
              value={chooser.value}
              min={chooser.min}
              max={chooser.max}
              onChange={(event) => chooser.setValue(event.target.value)}
              aria-describedby={`${fieldId}-result`}
            />
          </label>
          <div id={`${fieldId}-result`} aria-live="polite">
            {choice.error ? <p className="md-error" role="alert">{choice.error}</p> : null}
            {!choice.error && choice.startDate && choice.endDate ? (
              <p className="md-note">
                Week 1 starts <b>{day(choice.startDate)}</b> · {chooser.endLabel.toLowerCase()} <b>{day(choice.endDate)}</b>
              </p>
            ) : null}
            {choice.note && !choice.error ? <p className="md-note">{choice.note}</p> : null}
          </div>
          <button
            type="button"
            className="md-btn"
            disabled={working || !choice.startDate}
            onClick={() => { if (choice.startDate) void start(choice.startDate) }}
          >
            {working ? 'Starting…' : `Start ${template.name}`}
          </button>
        </div>
      ) : null}
    </ModeModal>
  )
}

// ─── Running panel: log a run, your runs, prebuilt plans ─────────────────────

/**
 * Shared block for every mode's running page. Uses the mode's --md-* palette,
 * so it fits each mode without its own markup.
 */
export function RunningPanel({ runs, showCatalogue = true, showStats = true, historyLimit = 8 }: {
  runs: RunPlan
  showCatalogue?: boolean
  showStats?: boolean
  historyLimit?: number
}) {
  const [logOpen, setLogOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const history = runs.history.slice(0, historyLimit)
  const { mode, today } = useMode()
  const totalKm = Math.round(runs.history.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0) / 100) / 10

  return (
    <div className="md-running">
      {showStats ? <RunStats history={runs.history} today={today} plan={runs.plan} /> : null}
      <section className="md-section" aria-labelledby="md-runs-title">
        <div className="md-section__head">
          <h2 id="md-runs-title" className="md-subtitle">Your runs</h2>
          <span className="md-row__actions">
            <Link to={withModeQuery('/record', mode.id)} className="md-btn">Record</Link>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setLogOpen(true)}>Log a run or walk</button>
          </span>
        </div>
        <p className="md-note">{runs.history.length ? `${plural(runs.history.length, 'activity', 'activities')} · ${totalKm} km logged` : 'No runs or walks yet. Log one, or start a plan below.'}</p>
        {history.length > 0 ? (
          <ul className="md-list">
            {history.map(entry => (
              <li key={entry.key} className="md-row">
                <span className="md-row__date">{fmt(entry.date, { day: 'numeric', month: 'short' })}</span>
                <span className="md-row__main">
                  <b>{entry.title}</b>
                  <small>{entryLine(entry)}</small>
                </span>
                {entry.freeRun ? (
                  <span className="md-row__actions">
                    {entry.activityId
                      ? <Link to={withModeQuery(runDetailPath(entry) ?? '/running', mode.id)} className="md-btn md-btn--ghost md-btn--sm" aria-label={`View ${entry.activityType === 'walk' ? 'walk' : 'run'} on ${entry.date}`}>View</Link>
                      : <button type="button" className="md-btn md-btn--ghost md-btn--sm" onClick={() => setEditing(entry.freeRun)} aria-label={`Edit ${entry.activityType === 'walk' ? 'walk' : 'run'} on ${entry.date}`}>Edit</button>}
                    <button type="button" className="md-btn md-btn--ghost md-btn--sm" onClick={() => { if (entry.freeRun) void runs.deleteFreeRun(entry.freeRun) }} aria-label={`Delete ${entry.activityType === 'walk' ? 'walk' : 'run'} on ${entry.date}`}>Delete</button>
                  </span>
                ) : <span className="md-row__tag">Plan</span>}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {showCatalogue ? (
        <section className="md-section" aria-labelledby="md-plans-title">
          <div className="md-section__head">
            <h2 id="md-plans-title" className="md-subtitle">Prebuilt plans</h2>
            {runs.active ? <button type="button" className="md-btn md-btn--ghost md-btn--sm" onClick={() => void runs.stop()}>Stop current plan</button> : null}
          </div>
          <ul className="md-list">
            {runs.catalogue.map(plan => {
              const isActive = runs.template?.id === plan.id
              return (
                <li key={plan.id} className={cx('md-row', isActive && 'is-on')}>
                  <span className="md-row__main">
                    <b>{plan.name}</b>
                    <small>{plan.goal} · {plan.weeks} weeks · {plan.level}</small>
                    <small>{plan.description}</small>
                  </span>
                  <button
                    type="button"
                    className={cx('md-btn md-btn--sm', isActive && 'md-btn--ghost')}
                    onClick={() => setStarting(plan.id)}
                    aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
                  >
                    {isActive ? 'Restart' : 'Start'}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <FreeRunDialog runs={runs} open={logOpen || editing !== null} run={editing} onClose={() => { setLogOpen(false); setEditing(null) }} />
      <StartPlanDialog runs={runs} planId={starting} onClose={() => setStarting(null)} />
    </div>
  )
}
