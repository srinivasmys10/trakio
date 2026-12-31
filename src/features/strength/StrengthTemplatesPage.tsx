import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { toErrorMessage } from '../../lib/errors'
import { loadExerciseLibrary } from '../../lib/exerciseLibrary'
import { addWeeks, currentMondayISO, formatWeekRange, weekdayName } from '../../lib/dates'
import { loadWeekWorkout, addWorkoutSlots } from '../../lib/workoutPlan'
import { STRENGTH_TEMPLATES } from '../../data/strengthTemplates'
import { expandWorkoutTemplate, templateToWeekEntries, type TemplateMatch } from '../../lib/workoutTemplates'
import {
  WEEKDAYS, type ExerciseLibraryItem, type Weekday, type WorkoutSlot, type WorkoutTemplate, type WorkoutTemplateExercise,
} from '../../types'
import './strength.css'

interface TemplateApplyPanelProps {
  template: WorkoutTemplate
  matches: TemplateMatch[]
  unmatched: WorkoutTemplateExercise[]
  onClose: () => void
  onApplied: (result: { weekStart: string; weekday: Weekday; message: string }) => void
}

function TemplateApplyPanel({ template, matches, unmatched, onClose, onApplied }: TemplateApplyPanelProps) {
  const titleId = useId()
  const [weekStart, setWeekStart] = useState(() => currentMondayISO())
  const [weekday, setWeekday] = useState<Weekday>(() => weekdayName(new Date()) as Weekday)
  const [existing, setExisting] = useState<WorkoutSlot[] | null>(null)
  const [loadingSlots, setLoadingSlots] = useState(true)
  const [slotsError, setSlotsError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoadingSlots(true)
    setSlotsError('')
    setExisting(null)
    void loadWeekWorkout(weekStart)
      .then(slots => { if (!cancelled) setExisting(slots) })
      .catch((e: unknown) => {
        if (!cancelled) setSlotsError(toErrorMessage(e, 'Could not check your planner for that week. Please try again.'))
      })
      .finally(() => { if (!cancelled) setLoadingSlots(false) })
    return () => { cancelled = true }
  }, [weekStart, reloadTick])

  const weekSlotCount = existing?.length ?? 0
  const daySlotCount = existing?.filter(slot => slot.weekday === weekday).length ?? 0
  const needsConfirmation = weekSlotCount > 0
  const canApply = matches.length > 0 && !loadingSlots && !slotsError && existing !== null
    && (!needsConfirmation || confirmed) && !saving

  const changeWeek = (nextWeekStart: string) => {
    setWeekStart(nextWeekStart)
    setConfirmed(false)
    setError('')
  }

  const handleApply = async () => {
    if (!canApply) return
    setSaving(true)
    setError('')
    try {
      // Re-read just before writing so confirmation covers the current week.
      const latest = await loadWeekWorkout(weekStart)
      const entries = templateToWeekEntries(matches, weekday, latest)
      if (entries.length === 0) {
        setError('No matching exercises are available to add.')
        return
      }
      const created = await addWorkoutSlots(weekStart, entries)
      if (created.length === 0) {
        setError('Could not add the template to your planner. Please try again.')
        return
      }
      const skipped = unmatched.length > 0
        ? ` Skipped ${unmatched.length} unmatched exercise${unmatched.length === 1 ? '' : 's'}: ${unmatched.map(item => item.name).join(', ')}.`
        : ''
      onApplied({
        weekStart,
        weekday,
        message: `Added ${created.length} exercise${created.length === 1 ? '' : 's'} from ${template.name} to ${weekday}, ${formatWeekRange(weekStart)}.${skipped}`,
      })
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not add the template to your planner. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="strength-apply-panel" aria-labelledby={titleId}>
      <div className="strength-card-head">
        <h3 id={titleId} className="strength-card-title"><Icon name="plans" size={16} /> Apply to a week</h3>
        <button type="button" className="strength-link-btn" onClick={onClose} disabled={saving}>Close</button>
      </div>

      <p className="strength-muted">
        Adds the {matches.length} matched exercise{matches.length === 1 ? '' : 's'} to a normal editable planner day.
        Nothing is removed or overwritten.
      </p>

      <div className="strength-apply-week" role="group" aria-label="Target week">
        <button
          type="button"
          className="strength-icon-btn"
          onClick={() => changeWeek(addWeeks(weekStart, -1))}
          aria-label="Previous week"
        >
          <Icon name="chevron-left" size={16} />
        </button>
        <span className="strength-apply-week-label">{formatWeekRange(weekStart)}</span>
        <button
          type="button"
          className="strength-icon-btn"
          onClick={() => changeWeek(addWeeks(weekStart, 1))}
          aria-label="Next week"
        >
          <Icon name="chevron-right" size={16} />
        </button>
        <button
          type="button"
          className="strength-link-btn"
          onClick={() => changeWeek(currentMondayISO())}
          disabled={weekStart === currentMondayISO()}
        >
          This week
        </button>
      </div>

      <label className="strength-field">
        <span className="strength-field-label">Day</span>
        <select
          value={weekday}
          onChange={event => {
            setWeekday(event.target.value as Weekday)
            setConfirmed(false)
            setError('')
          }}
        >
          {WEEKDAYS.map(day => <option key={day} value={day}>{day}</option>)}
        </select>
      </label>

      {loadingSlots ? (
        <p className="strength-muted" role="status">Checking that week’s planner…</p>
      ) : slotsError ? (
        <p className="strength-error" role="alert">
          <Icon name="alert" size={15} /> {slotsError}
          <button type="button" className="strength-link-btn" onClick={() => setReloadTick(tick => tick + 1)}>Retry</button>
        </p>
      ) : needsConfirmation ? (
        <>
          <div className="strength-apply-warning" role="status">
            <Icon name="alert" size={15} />
            <span>
              That week already has {weekSlotCount} planned exercise{weekSlotCount === 1 ? '' : 's'} across{' '}
              {new Set((existing ?? []).map(slot => slot.weekday)).size} day{new Set((existing ?? []).map(slot => slot.weekday)).size === 1 ? '' : 's'}
              {daySlotCount > 0 ? `, including ${daySlotCount} on ${weekday}` : ''}.
              {' '}Applying this template adds to them and leaves existing exercises untouched.
            </span>
          </div>
          <label className="strength-checkbox-field">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={event => setConfirmed(event.target.checked)}
            />
            <span>
              <strong>Add to this existing week</strong>
              <span className="strength-muted">Confirm before changing a week that already has a plan.</span>
            </span>
          </label>
        </>
      ) : (
        <p className="strength-notice" role="status">
          <Icon name="info" size={16} /> {weekday}, {formatWeekRange(weekStart)} is empty and ready for this template.
        </p>
      )}

      {unmatched.length > 0 && (
        <p className="strength-muted">
          Not added ({unmatched.length}): {unmatched.map(item => item.name).join(', ')}. Add or alias
          {' '}these exercises in your library first if you want them included.
        </p>
      )}

      {error && (
        <p className="strength-error" role="alert"><Icon name="alert" size={15} /> {error}</p>
      )}

      <div className="strength-inline-actions">
        <button
          type="button"
          className="strength-primary-btn"
          onClick={() => void handleApply()}
          disabled={!canApply}
        >
          <Icon name="plus" size={16} />
          {saving ? 'Adding…' : `Add ${matches.length} exercise${matches.length === 1 ? '' : 's'} to ${weekday}`}
        </button>
        <Link
          to={`/workout?tab=plan&week=${encodeURIComponent(weekStart)}`}
          className="strength-secondary-btn"
        >
          Open planner
        </Link>
      </div>
    </section>
  )
}

export default function StrengthTemplatesPage() {
  const [library, setLibrary] = useState<ExerciseLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [applyNotice, setApplyNotice] = useState<{ weekStart: string; weekday: Weekday; message: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const items = await loadExerciseLibrary()
      setLibrary(items)
      setError('')
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not load your exercise library. Please try again.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onSynced = () => { void refresh() }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [refresh])

  const expansions = useMemo(
    () => STRENGTH_TEMPLATES.map(template => expandWorkoutTemplate(template, library)),
    [library],
  )

  const publishedCount = useMemo(
    () => library.filter(ex => ex.id > 0 && !ex.is_draft).length,
    [library],
  )

  return (
    <div className="strength-page">
      <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to workouts</Link>
      <section className="strength-hero">
        <div>
          <p className="strength-kicker">Workout templates</p>
          <h1 className="strength-title">Templates</h1>
          <p className="strength-lede">
            Plan a week from a built-in template or start a workout right away. Templates match exercise names and
            aliases against your own library and show anything that is missing — they never create exercises for you.
          </p>
        </div>
      </section>

      {error && (
        <p className="strength-error" role="alert">
          <Icon name="alert" size={15} /> {error}
          <button type="button" className="strength-link-btn" onClick={() => void refresh()}>Retry</button>
        </p>
      )}

      {applyNotice && (
        <div className="strength-notice" role="status">
          <Icon name="check" size={16} />
          <span>
            {applyNotice.message}{' '}
            <Link to={`/workout?tab=plan&week=${encodeURIComponent(applyNotice.weekStart)}`} className="strength-link-btn">
              View in planner
            </Link>
            {' '}·{' '}
            <Link
              to={`/strength/start?day=${encodeURIComponent(applyNotice.weekStart)}&weekday=${encodeURIComponent(applyNotice.weekday)}`}
              className="strength-link-btn"
            >
              Start {applyNotice.weekday} workout
            </Link>
          </span>
          <button type="button" className="strength-link-btn" onClick={() => setApplyNotice(null)}>Dismiss</button>
        </div>
      )}

      {loading ? (
        <p className="strength-muted" role="status">Loading templates…</p>
      ) : publishedCount === 0 ? (
        <div className="strength-notice" role="status">
          <Icon name="info" size={16} />
          Your exercise library is empty. Add exercises in the
          {' '}<Link to="/workout?tab=library" className="strength-link-btn">planner library</Link>{' '}
          to make templates usable.
        </div>
      ) : null}

      <div className="strength-template-grid">
        {expansions.map(({ template, matched, unmatched }) => (
          <article key={template.id} className="strength-card strength-template-card">
            <div className="strength-card-head">
              <div>
                <span className="strength-kicker">{template.focus}</span>
                <h2 className="strength-card-title">{template.name}</h2>
              </div>
              <span className="strength-tag">{matched.length}/{template.exercises.length} matched</span>
            </div>
            <p className="strength-muted">{template.description}</p>

            <ul className="strength-template-list">
              {matched.map(({ templateExercise, exercise }) => (
                <li key={`${template.id}-${templateExercise.name}`} className="strength-template-row strength-template-row--matched">
                  <Icon name="check" size={15} />
                  <span className="strength-template-name">{exercise.name}</span>
                  <span className="strength-muted">
                    {templateExercise.sets} × {templateExercise.reps}
                    {templateExercise.restSec ? ` · ${templateExercise.restSec}s rest` : ''}
                  </span>
                </li>
              ))}
              {unmatched.map(templateExercise => (
                <li key={`${template.id}-${templateExercise.name}`} className="strength-template-row strength-template-row--missing">
                  <Icon name="alert" size={15} />
                  <span className="strength-template-name">{templateExercise.name}</span>
                  <span className="strength-muted">
                    Not in your library — add it first
                    {templateExercise.aliases && templateExercise.aliases.length > 0
                      ? ` (aliases: ${templateExercise.aliases.join(', ')})`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>

            {unmatched.length > 0 && (
              <p className="strength-muted">
                {unmatched.length} exercise{unmatched.length === 1 ? '' : 's'} won’t be added because {unmatched.length === 1 ? 'it is' : 'they are'} not in your library.
              </p>
            )}

            <div className="strength-inline-actions">
              {matched.length > 0 ? (
                <>
                  <Link to={`/strength/start?template=${encodeURIComponent(template.id)}`} className="strength-primary-btn">
                    <Icon name="play" size={16} /> Start template
                  </Link>
                  <button
                    type="button"
                    className="strength-secondary-btn"
                    aria-expanded={applyingId === template.id}
                    onClick={() => {
                      setApplyNotice(null)
                      setApplyingId(current => current === template.id ? null : template.id)
                    }}
                  >
                    <Icon name="plans" size={16} /> Apply to a week
                  </button>
                </>
              ) : (
                <span className="strength-muted">Add at least one matching exercise to use this template.</span>
              )}
            </div>

            {applyingId === template.id && (
              <TemplateApplyPanel
                template={template}
                matches={matched}
                unmatched={unmatched}
                onClose={() => setApplyingId(null)}
                onApplied={result => {
                  setApplyingId(null)
                  setApplyNotice(result)
                }}
              />
            )}
          </article>
        ))}
      </div>
    </div>
  )
}
