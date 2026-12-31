import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useUnits } from '../../hooks/useUnits'
import { useTheme } from '../../hooks/useTheme'
import { formatDateMedium } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { loadStrengthSession, deleteStrengthSession, loadStrengthSessions } from '../../lib/strengthSessions'
import { sessionPRFlags, summarizeSession } from '../../lib/strengthStats'
import { formatDuration } from '../../lib/strengthModel'
import { formatSetSummary, formatVolumeKg } from '../../lib/strengthFormat'
import type { StrengthSession } from '../../types'
import './strength.css'

const SessionShareDialog = lazy(() => import('./share/SessionShareDialog'))

const SET_KIND_LABELS = {
  working: 'Working',
  warmup: 'Warm-up',
  drop: 'Drop',
  failure: 'Failure',
} as const

export default function StrengthSessionDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const units = useUnits()
  const { theme } = useTheme()
  const [session, setSession] = useState<StrengthSession | null>(null)
  const [allSessions, setAllSessions] = useState<StrengthSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareNotice, setShareNotice] = useState('')

  const refresh = useCallback(async (showLoading = false) => {
    if (!id) {
      setError('Workout not found.')
      setLoading(false)
      return
    }
    if (showLoading) setLoading(true)
    try {
      const [loaded, list] = await Promise.all([
        loadStrengthSession(id),
        loadStrengthSessions().catch(() => [] as StrengthSession[]),
      ])
      setSession(loaded)
      setAllSessions(list)
      setError(loaded ? '' : 'Workout not found or it may have been deleted.')
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not load that workout. Please try again.'))
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void refresh(true)
    const onSynced = () => { void refresh() }
    const onChanged = () => { void refresh() }
    window.addEventListener('trakio:offline-synced', onSynced)
    window.addEventListener('trakio:strength-changed', onChanged)
    return () => {
      window.removeEventListener('trakio:offline-synced', onSynced)
      window.removeEventListener('trakio:strength-changed', onChanged)
    }
  }, [refresh])

  const flags = useMemo(
    () => (session ? sessionPRFlags(allSessions.length > 0 ? allSessions : [session], session.id) : new Map()),
    [allSessions, session],
  )
  const prExerciseIds = useMemo(
    () => new Set([...flags.entries()].filter(([, flag]) => flag.heaviestWeight || flag.bestE1Rm).map(([exerciseId]) => exerciseId)),
    [flags],
  )

  const handleDelete = async () => {
    if (!session) return
    setDeleting(true)
    setError('')
    try {
      await deleteStrengthSession(session.id)
      navigate('/workout?tab=strength', { replace: true })
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not delete that workout. Please try again.'))
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  if (loading) {
    return (
      <div className="strength-page">
        <p className="strength-muted" role="status">Loading workout…</p>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="strength-page">
        <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to workouts</Link>
        <div className="strength-error" role="alert"><Icon name="alert" size={16} /> {error || 'Workout not found.'}</div>
      </div>
    )
  }

  const summary = summarizeSession(session)

  return (
    <div className="strength-page">
      <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to workouts</Link>

      <section className="strength-hero strength-detail-hero">
        <div>
          <p className="strength-kicker">{formatDateMedium(session.localDate)}</p>
          <h1 className="strength-title">{session.name}</h1>
          <div className="strength-session-tags">
            {session.isDeload && <span className="strength-tag strength-tag--deload">Deload</span>}
            {session.source === 'template' && <span className="strength-tag">From template</span>}
            {session.pending && <span className="strength-pending-pill"><Icon name="cloud-off" size={12} /> Pending sync</span>}
          </div>
          {session.notes && <p className="strength-lede">{session.notes}</p>}
        </div>
        <div className="strength-inline-actions">
          <button type="button" className="strength-secondary-btn" onClick={() => { setShareNotice(''); setShareOpen(true) }}>
            <Icon name="share" size={16} /> Share image
          </button>
          <Link to={`/strength/edit/${session.id}`} className="strength-secondary-btn">
            <Icon name="edit" size={16} /> Edit workout
          </Link>
          <button type="button" className="strength-danger-btn" onClick={() => setConfirmDelete(true)} disabled={deleting}>
            <Icon name="trash" size={16} /> Delete
          </button>
        </div>
      </section>

      {error && <p className="strength-error" role="alert"><Icon name="alert" size={15} /> {error}</p>}
      {shareNotice && <p className="strength-muted" role="status">{shareNotice}</p>}

      {shareOpen && (
        <Suspense fallback={null}>
          <SessionShareDialog
            session={session}
            units={units}
            dark={theme === 'dark'}
            prExerciseIds={prExerciseIds}
            onClose={() => setShareOpen(false)}
            onDone={result => {
              setShareOpen(false)
              setShareNotice(result === 'downloaded' ? 'Image downloaded.'
                : result === 'copied' ? 'Workout summary copied.'
                  : 'Image ready to share.')
            }}
          />
        </Suspense>
      )}

      {confirmDelete && (
        <section className="strength-card strength-confirm-card" role="alertdialog" aria-label="Delete workout">
          <p>Delete “{session.name}” permanently? This removes it from history and syncs the deletion.</p>
          <div className="strength-inline-actions">
            <button type="button" className="strength-danger-btn" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete workout'}
            </button>
            <button type="button" className="strength-secondary-btn" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Cancel
            </button>
          </div>
        </section>
      )}

      <section className="strength-stats-grid" aria-label="Session summary">
        <div className="strength-stat-card">
          <span className="strength-stat-label">Exercises</span>
          <strong className="strength-stat-value">{summary.exercises}</strong>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Working sets</span>
          <strong className="strength-stat-value">{summary.workingSets}</strong>
          <span className="strength-stat-sub">{summary.totalSets} total</span>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Volume</span>
          <strong className="strength-stat-value">{formatVolumeKg(summary.volumeKg, units)}</strong>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Duration</span>
          <strong className="strength-stat-value">{formatDuration(session.durationSec)}</strong>
        </div>
      </section>

      {session.exercises.map(exercise => {
        const pr = flags.get(exercise.exerciseId)
        return (
          <section key={exercise.id} className="strength-card strength-exercise-card" aria-label={exercise.exerciseName}>
            <div className="strength-exercise-head">
              <div>
                <h2 className="strength-exercise-title">{exercise.exerciseName}</h2>
                {exercise.notes && <p className="strength-muted">{exercise.notes}</p>}
              </div>
              <div className="strength-pr-badges">
                {pr?.heaviestWeight && (
                  <span className="strength-tag strength-tag--pr"><Icon name="flag" size={12} /> Heaviest PR</span>
                )}
                {pr?.bestE1Rm && (
                  <span className="strength-tag strength-tag--pr"><Icon name="target" size={12} /> e1RM PR</span>
                )}
              </div>
            </div>
            {exercise.restSec !== null && (
              <p className="strength-muted">Rest target: {exercise.restSec}s</p>
            )}
            <div className="strength-detail-sets">
              {exercise.sets.map((set, index) => (
                <div key={set.id} className="strength-detail-set">
                  <span className="strength-set-number">{index + 1}</span>
                  <span className={`strength-tag strength-tag--${set.setKind}`}>{SET_KIND_LABELS[set.setKind]}</span>
                  <span className="strength-detail-set-main">
                    {formatSetSummary(set, units)}
                    {set.rpe !== null && ` · RPE ${set.rpe}`}
                    {set.rir !== null && ` · RIR ${set.rir}`}
                  </span>
                  {set.weightKg !== null && set.reps !== null && set.reps > 0 && (
                    <span className="strength-muted">
                      {set.reps === 1 ? '' : `${(set.weightKg * (1 + set.reps / 30)).toFixed(1)} kg e1RM`}
                    </span>
                  )}
                  {set.note && <span className="strength-muted">{set.note}</span>}
                </div>
              ))}
            </div>
            {exercise.sets.length === 0 && <p className="strength-muted">No sets recorded.</p>}
          </section>
        )
      })}
    </div>
  )
}
