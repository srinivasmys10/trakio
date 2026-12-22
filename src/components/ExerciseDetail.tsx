import { useEffect, useState } from 'react'
import BodyDiagram from './BodyDiagram'
import { EXERCISE_TYPE_LABELS, type ExerciseLibraryItem } from '../types'

// ─── Local favourites (device-only) ──────────────────────────────────────────

const FAV_KEY = 'trakio_exercise_favourites_v1'

function loadFavourites(): Set<number> {
  try {
    const raw = localStorage.getItem(FAV_KEY)
    return raw ? new Set(JSON.parse(raw) as number[]) : new Set()
  } catch { return new Set() }
}

function saveFavourites(ids: Set<number>): void {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...ids])) } catch { /* ignore */ }
}

// ─── Description → numbered "how to do it" steps ─────────────────────────────

function parseSteps(exercise: ExerciseLibraryItem): string[] {
  const raw = exercise.description.trim()
  if (!raw) {
    const sets = exercise.default_sets
    return [`Complete ${sets} set${sets === 1 ? '' : 's'} of ${exercise.default_reps} reps.`]
  }

  const lines = raw
    .split(/\n+/)
    .map(line => line.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '').trim())
    .filter(Boolean)

  if (lines.length > 1) return lines

  const sentences = raw
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean)

  return sentences.length > 1 ? sentences : [raw]
}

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
  onPlan?:   (exercise: ExerciseLibraryItem) => Promise<void>
}

export default function ExerciseDetail({
  exercise, saving, backLabel = 'Library',
  lastPerformed = null, lastPerformedLoading = false, lastPerformedError = null,
  onBack, onEdit, onDelete, onPlan,
}: ExerciseDetailProps) {
  const info = EXERCISE_TYPE_LABELS[exercise.exercise_type]

  const [favourites, setFavourites] = useState<Set<number>>(loadFavourites)
  const [planState,  setPlanState]  = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [planError,  setPlanError]  = useState('')

  useEffect(() => { saveFavourites(favourites) }, [favourites])

  const isFavourite = favourites.has(exercise.id)
  const toggleFavourite = () => {
    setFavourites(prev => {
      const next = new Set(prev)
      if (next.has(exercise.id)) next.delete(exercise.id)
      else next.add(exercise.id)
      return next
    })
  }

  const steps = parseSteps(exercise)

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${exercise.name}"? This removes it from all workout plans.`)) return
    await onDelete()
  }

  const handlePlan = async () => {
    if (!onPlan) return
    setPlanState('saving'); setPlanError('')
    try {
      await onPlan(exercise)
      setPlanState('done')
    } catch (e) {
      setPlanState('error')
      setPlanError(e instanceof Error ? e.message : 'Could not add to your plan')
    }
  }

  const tags = [
    { key: 'type',  icon: info.icon, label: info.label },
    ...(exercise.impact_areas[0] ? [{ key: 'area', icon: '🎯', label: exercise.impact_areas[0].replace(/_/g, ' ') }] : []),
    { key: 'dose',  icon: '🔁', label: `${exercise.default_sets} sets × ${exercise.default_reps}` },
  ]

  return (
    <div className="fade-in">
      <button onClick={onBack} className="exercise-detail-back" type="button">
        <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>←</span> {backLabel}
      </button>

      <div className="exercise-detail-grid">
        {/* ── Main card ── */}
        <section className="exercise-detail-main">
          <div className="exercise-detail-top">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {tags.map(tag => (
                <span key={tag.key} className="exercise-pill">
                  <span aria-hidden="true">{tag.icon}</span> {tag.label}
                </span>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={toggleFavourite}
                aria-pressed={isFavourite}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  padding: '9px 16px', borderRadius: 999, fontSize: 13, fontWeight: 600,
                  cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.2s',
                  background: isFavourite ? 'rgba(255,154,31,0.14)' : 'var(--bg-input)',
                  border: `1px solid ${isFavourite ? 'var(--amber)' : 'var(--border-input)'}`,
                  color: isFavourite ? 'var(--amber)' : 'var(--text-secondary)',
                }}
              >
                <span aria-hidden="true" style={{ fontSize: 16, lineHeight: 1 }}>{isFavourite ? '♥' : '♡'}</span>
                {isFavourite ? 'Favourited' : 'Favourite'}
              </button>
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit ${exercise.name}`}
                title="Edit exercise"
                style={{
                  width: 38, height: 38, borderRadius: '50%', background: 'var(--bg-input)',
                  border: '1px solid var(--border-input)', color: 'var(--blue)',
                  fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', flexShrink: 0,
                }}
              >✏</button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={saving}
                aria-label={`Delete ${exercise.name}`}
                title="Delete exercise"
                style={{
                  width: 38, height: 38, borderRadius: '50%', background: 'rgba(248,113,113,0.08)',
                  border: '1px solid rgba(248,113,113,0.25)', color: 'var(--red)',
                  fontSize: 14, cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}
              >🗑</button>
            </div>
          </div>

          <h1 style={{
            fontSize: 'clamp(36px, 5.5vw, 58px)', fontWeight: 800, lineHeight: 1.05,
            letterSpacing: '-0.025em', color: 'var(--text-primary)', marginTop: 22,
            fontFamily: 'inherit', textTransform: 'none',
          }}>
            {exercise.name}
          </h1>
          <div style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 10 }}>
            {info.label.toLowerCase()}
            {exercise.impact_areas.length > 1 && (
              <> · {exercise.impact_areas.slice(1).join(', ')}</>
            )}
          </div>

          <div className="exercise-detail-body">
            {/* Diagram + legend */}
            <div className="exercise-detail-diagram">
              <BodyDiagram areas={exercise.impact_areas} />

              {exercise.audio_url && (
                <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
                  <div style={{
                    fontSize: 10, fontWeight: 700, color: 'var(--text-muted)',
                    textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6,
                  }}>🎙 Audio Cue</div>
                  <audio src={exercise.audio_url} controls style={{ width: '100%', height: 32 }} />
                </div>
              )}
            </div>

            {/* How to do it */}
            <div>
              <h2 style={{
                fontSize: 22, fontWeight: 800, color: 'var(--text-primary)',
                fontFamily: 'inherit', textTransform: 'none', letterSpacing: '-0.01em',
                marginBottom: 18,
              }}>
                How to do it
              </h2>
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
        <aside className="exercise-detail-side">
          <div className="exercise-side-card">
            <div className="exercise-side-title">
              <span aria-hidden="true">📅</span> Last performed
            </div>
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
              <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 8 }}>⚠ {lastPerformedError}</div>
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
                <span aria-hidden="true">{planState === 'done' ? '✓' : '+'}</span>
                {planState === 'saving' ? 'Adding…' : planState === 'done' ? 'Added to today' : 'Plan this exercise'}
              </button>
            )}
            {planState === 'error' && (
              <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 8 }}>⚠ {planError}</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
