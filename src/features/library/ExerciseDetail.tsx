import { useEffect, useId, useRef, useState } from 'react'
import BodyDiagram from './BodyDiagram'
import { useAuth } from '../../hooks/useAuth'
import { useFavourites } from '../../hooks/useFavourites'
import { exerciseTypeInfo, type ExerciseLibraryItem } from '../../types'
import { toErrorMessage } from '../../lib/errors'
import Icon, { type IconName } from '../../components/Icon'
import { exerciseTypeIcon } from '../../components/iconMap'
import { parseSteps } from '../../lib/exerciseSteps'
import {
  DIFFICULTY_LABELS, exerciseEquipment, exercisePrimaryMuscles,
  exerciseSecondaryMuscles,
} from '../../lib/exerciseMetadata'
import { muscleName } from '../../lib/muscles'

function formatLastPerformed(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Nothing logged yet.'
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

// ─── Component ────────────────────────────────────────────────────────────────

interface ExerciseDetailProps {
  exercise:  ExerciseLibraryItem
  saving:    boolean
  backLabel?: string
  lastPerformed?: string | null
  lastPerformedLoading?: boolean
  lastPerformedError?: string | null
  onBack:    () => void
  onEdit:    () => void
  onDelete:  () => Promise<void>
  /** Hides an exercise someone else created from your library. */
  onHide?:   () => Promise<void>
  onPlan?:   (exercise: ExerciseLibraryItem) => Promise<void>
  /** Publishes a local draft to the shared library after confirmation. */
  onPublish?: () => Promise<void>
  /** Discards a local draft without touching the shared library. */
  onDiscard?: () => Promise<void>
}

export default function ExerciseDetail({
  exercise, saving, backLabel = 'Library',
  lastPerformed = null, lastPerformedLoading = false, lastPerformedError = null,
  onBack, onEdit, onDelete, onHide, onPlan, onPublish, onDiscard,
}: ExerciseDetailProps) {
  const info = exerciseTypeInfo(exercise.exercise_type)
  const { user } = useAuth()
  const canManage = !!user && exercise.created_by === user.id && exercise.is_starter !== true
  const isDraft = exercise.is_draft === true
  const confirmId = useId()

  const { favourites, toggleFavourite: toggleFavouriteId } = useFavourites()
  const [planState,  setPlanState]  = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [planError,  setPlanError]  = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const publishTriggerRef = useRef<HTMLButtonElement>(null)
  const publishCancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (confirmPublish) publishCancelRef.current?.focus()
  }, [confirmPublish])

  const closePublishConfirm = () => {
    setConfirmPublish(false)
    publishTriggerRef.current?.focus()
  }

  const isFavourite = favourites.has(exercise.id)
  const toggleFavourite = () => toggleFavouriteId(exercise.id)

  const steps = parseSteps(exercise)
  const primaryMuscles = exercisePrimaryMuscles(exercise)
  const secondaryMuscles = exerciseSecondaryMuscles(exercise).filter(muscle => !primaryMuscles.includes(muscle))
  const equipment = exerciseEquipment(exercise)
  const diagramAreas = [...primaryMuscles, ...secondaryMuscles].length > 0
    ? [...primaryMuscles, ...secondaryMuscles]
    : [...(exercise.impact_areas ?? [])]
  const difficultyLabel = exercise.difficulty ? DIFFICULTY_LABELS[exercise.difficulty] : null

  const handleDelete = async () => {
    setDeleteError('')
    try {
      await onDelete()
    } catch (e: unknown) {
      setDeleteError(toErrorMessage(e, 'Could not delete this exercise.'))
    }
  }

  const handleHide = async () => {
    if (!onHide) return
    setDeleteError('')
    try {
      await onHide()
    } catch (e: unknown) {
      setDeleteError(toErrorMessage(e, 'Could not hide this exercise.'))
    }
  }

  const handlePublish = async () => {
    if (!onPublish) return
    setDeleteError('')
    setPublishing(true)
    try {
      await onPublish()
      setConfirmPublish(false)
    } catch (e: unknown) {
      setDeleteError(toErrorMessage(e, 'Could not publish this exercise.'))
    } finally {
      setPublishing(false)
    }
  }

  const handleDiscard = async () => {
    if (!onDiscard) return
    setDeleteError('')
    setDiscarding(true)
    try {
      await onDiscard()
    } catch (e: unknown) {
      setDeleteError(toErrorMessage(e, 'Could not discard this draft.'))
    } finally {
      setDiscarding(false)
    }
  }

  const handlePlan = async () => {
    if (!onPlan) return
    setPlanState('saving'); setPlanError('')
    try {
      await onPlan(exercise)
      setPlanState('done')
    } catch (e: unknown) {
      setPlanState('error')
      setPlanError(toErrorMessage(e, 'Could not add to your plan'))
    }
  }

  const tags: { key: string; icon: IconName; label: string }[] = [
    { key: 'type',  icon: exerciseTypeIcon(exercise.exercise_type), label: info.label },
    ...(primaryMuscles[0]
      ? [{ key: 'area', icon: 'target' as const, label: muscleName(primaryMuscles[0]) }]
      : (exercise.impact_areas?.[0]
        ? [{ key: 'area', icon: 'target' as const, label: exercise.impact_areas[0].replace(/_/g, ' ') }]
        : [])),
    ...(difficultyLabel
      ? [{ key: 'difficulty', icon: 'spark' as const, label: difficultyLabel }]
      : []),
    ...equipment.slice(0, 2).map(item => ({
      key: `equipment-${item}`,
      icon: 'workout' as const,
      label: item.replace(/-/g, ' '),
    })),
    { key: 'dose',  icon: 'repeat' as const, label: `${exercise.default_sets} sets × ${exercise.default_reps}` },
  ]

  return (
    <div className="fade-in">
      <button onClick={onBack} className="exercise-detail-back" type="button">
        <Icon name="arrow-left" size={18} /> {backLabel}
      </button>

      <div className="exercise-detail-grid">
        {/* ── Main card ── */}
        <section className="exercise-detail-main" aria-label="Exercise details">
          <div className="exercise-detail-top">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {tags.map(tag => (
                <span key={tag.key} className="exercise-pill">
                  <Icon name={tag.icon} size={15} /> {tag.label}
                </span>
              ))}
              {exercise.is_starter && (
                <span className="exercise-pill" style={{ borderColor: 'var(--green)', color: 'var(--green)' }}>
                  <Icon name="check" size={14} /> Starter exercise · read-only
                </span>
              )}
              {isDraft && (
                <span className="exercise-pill" style={{ borderColor: 'var(--amber)', color: 'var(--amber)' }}>
                  <Icon name="edit" size={14} /> Draft · only on this device
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={toggleFavourite}
                aria-pressed={isFavourite}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  minHeight: 44, padding: '9px 16px', borderRadius: 999, fontSize: 13, fontWeight: 600,
                  cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.2s',
                  background: isFavourite
                    ? 'color-mix(in srgb, var(--amber) 14%, transparent)'
                    : 'var(--bg-input)',
                  border: `1px solid ${isFavourite ? 'var(--amber)' : 'var(--border-input)'}`,
                  color: isFavourite ? 'var(--amber)' : 'var(--text-secondary)',
                }}
              >
                <Icon name="heart" size={16} style={{ fill: isFavourite ? 'currentColor' : 'none' }} />
                {isFavourite ? 'Favourited' : 'Favourite'}
              </button>
              {canManage && isDraft && onPublish && (
                <button
                  ref={publishTriggerRef}
                  type="button"
                  onClick={() => { setConfirmPublish(true); setDeleteError('') }}
                  disabled={saving || publishing || discarding}
                  aria-haspopup="dialog"
                  aria-expanded={confirmPublish}
                  data-testid="draft-publish-open"
                  style={{
                    minHeight: 44, padding: '0 16px', borderRadius: 999,
                    background: 'var(--green)', color: 'var(--on-accent)', border: 'none',
                    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >Publish to library</button>
              )}
              {canManage && isDraft && onDiscard && (
                <button
                  type="button"
                  onClick={() => void handleDiscard()}
                  disabled={saving || publishing || discarding}
                  aria-label={`Discard draft ${exercise.name}`}
                  data-testid="draft-discard"
                  style={{
                    minHeight: 44, padding: '0 14px', borderRadius: 999,
                    background: 'color-mix(in srgb, var(--red) 10%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)',
                    color: 'var(--red)', fontSize: 13, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >{discarding ? 'Discarding…' : 'Discard'}</button>
              )}
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={onEdit}
                    aria-label={`Edit ${exercise.name}`}
                    title="Edit exercise"
                    style={{
                      width: 44, height: 44, borderRadius: '50%', background: 'var(--bg-input)',
                      border: '1px solid var(--border-input)', color: 'var(--blue)',
                      fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', flexShrink: 0,
                    }}
                  ><Icon name="edit" size={18} /></button>
                  {!isDraft && (
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      disabled={saving}
                      aria-label={`Delete ${exercise.name}`}
                      title="Delete exercise"
                      style={{
                        width: 44, height: 44, borderRadius: '50%',
                        background: 'color-mix(in srgb, var(--red) 10%, transparent)',
                        border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)',
                        fontSize: 15, cursor: saving ? 'not-allowed' : 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      }}
                    ><Icon name="trash" size={18} /></button>
                  )}
                </>
              )}
              {!canManage && onHide && (
                <button
                  type="button"
                  onClick={() => void handleHide()}
                  disabled={saving}
                  aria-label={`Hide ${exercise.name} from my library`}
                  title="Hide from my library"
                  style={{
                    minHeight: 44, padding: '0 14px', borderRadius: 999, background: 'var(--bg-input)',
                    border: '1px solid var(--border-input)', color: 'var(--text-secondary)',
                    fontSize: 13, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, fontFamily: 'inherit',
                  }}
                ><Icon name="eye-off" size={16} /> Hide</button>
              )}
            </div>
          </div>

          {deleteError && (
            <div role="alert" className="exercise-alert"><Icon name="alert" size={15} /> {deleteError}</div>
          )}

          {confirmPublish && isDraft && (
            <div
              role="alertdialog"
              aria-labelledby={`${confirmId}-title`}
              aria-describedby={`${confirmId}-desc`}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || publishing) return
                event.preventDefault()
                closePublishConfirm()
              }}
              style={{
                marginTop: 14, padding: 14, borderRadius: 16,
                border: '1px solid color-mix(in srgb, var(--green) 45%, var(--border))',
                background: 'color-mix(in srgb, var(--green) 8%, transparent)',
              }}
            >
              <h3 id={`${confirmId}-title`} style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>
                Publish “{exercise.name}” to the shared library?
              </h3>
              <p id={`${confirmId}-desc`} style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                This needs an internet connection. Once published, everyone using trakio can see and plan this exercise.
                Until then it stays on this device only.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={publishing}
                  data-testid="draft-publish-confirm"
                  style={{
                    minHeight: 44, padding: '0 16px', borderRadius: 999, border: 'none',
                    background: 'var(--green)', color: 'var(--on-accent)',
                    fontSize: 13, fontWeight: 700, cursor: publishing ? 'default' : 'pointer', fontFamily: 'inherit',
                  }}
                >{publishing ? 'Publishing…' : 'Yes, publish'}</button>
                <button
                  ref={publishCancelRef}
                  type="button"
                  onClick={closePublishConfirm}
                  disabled={publishing}
                  style={{
                    minHeight: 44, padding: '0 16px', borderRadius: 999,
                    background: 'transparent', color: 'var(--text-secondary)',
                    border: '1px solid var(--border-input)',
                    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >Not now</button>
              </div>
            </div>
          )}

          <h2 style={{
            fontSize: 'clamp(36px, 5.5vw, 58px)', fontWeight: 800, lineHeight: 1.05,
            letterSpacing: '-0.025em', color: 'var(--text-primary)', marginTop: 22,
            fontFamily: 'inherit', textTransform: 'none',
          }}>
            {exercise.name}
          </h2>
          <div style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 10 }}>
            {info.label.toLowerCase()}
            {primaryMuscles.length > 0 && (
              <> · {primaryMuscles.map(muscleName).join(', ')}</>
            )}
            {secondaryMuscles.length > 0 && (
              <> · also {secondaryMuscles.map(muscleName).join(', ')}</>
            )}
          </div>

          <div className="exercise-detail-body">
            {/* Diagram + legend */}
            <div className="exercise-detail-diagram">
              <BodyDiagram areas={diagramAreas} />
            </div>

            {/* How to do it */}
            <div>
              <h3 style={{
                fontSize: 22, fontWeight: 800, color: 'var(--text-primary)',
                fontFamily: 'inherit', textTransform: 'none', letterSpacing: '-0.01em',
                marginBottom: 18,
              }}>
                How to do it
              </h3>
              <div>
                {steps.map((step, i) => (
                  <div key={i} className="exercise-step">
                    <span className="exercise-step-num">{i + 1}</span>
                    <span className="exercise-step-text">{step}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── Side card ── */}
        <aside className="exercise-detail-side" aria-label="Exercise actions">
          <div className="exercise-side-card">
            <h3 className="exercise-side-title">
              <Icon name="calendar" size={17} /> Last performed
            </h3>
            <p
              className="exercise-side-text"
              style={lastPerformed ? { color: 'var(--text-primary)', fontSize: 16, fontWeight: 700 } : undefined}
            >
              {lastPerformedLoading
                ? 'Checking…'
                : lastPerformed
                ? formatLastPerformed(lastPerformed)
                : 'Nothing logged yet.'}
            </p>
            {lastPerformed && !lastPerformedLoading && (
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                Most recent completed session
              </p>
            )}
            {lastPerformedError && (
              <div role="alert" className="exercise-alert exercise-alert--small"><Icon name="alert" size={14} /> {lastPerformedError}</div>
            )}

            {onPlan && (
              <button
                type="button"
                onClick={() => void handlePlan()}
                disabled={planState === 'saving' || planState === 'done'}
                className="exercise-side-btn"
                style={{
                  borderColor: planState === 'done' ? 'var(--green)' : undefined,
                  color: planState === 'done' ? 'var(--green)' : undefined,
                }}
              >
                <Icon name={planState === 'done' ? 'check' : 'plus'} size={16} />
                {planState === 'saving' ? 'Adding…' : planState === 'done' ? 'Added to today' : 'Plan this exercise'}
              </button>
            )}
            {planState === 'error' && (
              <div role="alert" className="exercise-alert exercise-alert--small"><Icon name="alert" size={14} /> {planError}</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
