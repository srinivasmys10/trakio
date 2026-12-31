import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useAuth } from '../../hooks/useAuth'
import { useUnits } from '../../hooks/useUnits'
import { formatDateMedium } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { loadStrengthSessions } from '../../lib/strengthSessions'
import { emitStrengthChanged } from '../../lib/strengthCache'
import { computePRs, summarizeSession, totalStats } from '../../lib/strengthStats'
import { formatDuration } from '../../lib/strengthModel'
import { formatVolumeKg, formatWeightKg } from '../../lib/strengthFormat'
import { deleteStrengthDraft, readStrengthDraft, type StrengthDraft } from '../../lib/offline/strengthDraftStore'
import type { StrengthSession } from '../../types'
import './strength.css'

interface StrengthHomeProps {
  /** Embedded inside the Workout hub tab instead of the standalone route. */
  embedded?: boolean
}

export default function StrengthHome({ embedded = false }: StrengthHomeProps = {}) {
  const { user } = useAuth()
  const units = useUnits()
  const [sessions, setSessions] = useState<StrengthSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<StrengthDraft | null>(null)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const list = await loadStrengthSessions()
      setSessions(list)
      setError('')
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not load your workouts. Please try again.'))
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

  const refreshDraft = useCallback(async () => {
    if (!user?.id) return
    setDraft(await readStrengthDraft(user.id))
  }, [user?.id])

  useEffect(() => {
    void refresh(true)
    void refreshDraft()
    const onChanged = () => { void refresh(); void refreshDraft() }
    const onNotice = (event: Event) => {
      const message = (event as CustomEvent<{ message?: string }>).detail?.message
      if (message) setNotice(message)
    }
    window.addEventListener('trakio:strength-changed', onChanged)
    window.addEventListener('trakio:offline-synced', onChanged)
    window.addEventListener('trakio:strength-notice', onNotice)
    return () => {
      window.removeEventListener('trakio:strength-changed', onChanged)
      window.removeEventListener('trakio:offline-synced', onChanged)
      window.removeEventListener('trakio:strength-notice', onNotice)
    }
  }, [refresh, refreshDraft])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 7000)
    return () => clearTimeout(timer)
  }, [notice])

  const totals = useMemo(() => totalStats(sessions), [sessions])
  const prs = useMemo(() => computePRs(sessions), [sessions])
  const recentPRs = useMemo(
    () => prs.filter(pr => pr.heaviestWeightKg !== null).sort((a, b) => (b.heaviestWeightKg ?? 0) - (a.heaviestWeightKg ?? 0)).slice(0, 4),
    [prs],
  )

  const discardDraft = async () => {
    if (!user?.id || !draft) return
    if (!window.confirm('Discard your in-progress workout? It will not be saved to history.')) return
    await deleteStrengthDraft(user.id)
    setDraft(null)
    emitStrengthChanged(user.id)
  }

  const actions = (
    <>
      <Link to="/strength/start" className="strength-primary-btn">
        <Icon name="plus" size={18} /> Start workout
      </Link>
      <Link to="/strength/templates" className="strength-secondary-btn">
        <Icon name="plans" size={17} /> Templates
      </Link>
      <Link to="/strength/progress" className="strength-secondary-btn">
        <Icon name="target" size={17} /> Progress &amp; PRs
      </Link>
      <Link to="/strength/import" className="strength-secondary-btn">
        <Icon name="download" size={17} /> Import
      </Link>
    </>
  )

  return (
    <div className={embedded ? 'strength-page strength-page--embedded' : 'strength-page'}>
      {embedded ? (
        <section className="strength-embedded-bar" aria-label="Strength actions">
          <div className="strength-embedded-copy">
            <p className="strength-kicker">Strength training</p>
            <p className="strength-muted">
              Log sets, reps and RPE — offline-safe with automatic sync. Sessions land on their planner day and heatmap.
            </p>
          </div>
          <div className="strength-hero-actions">{actions}</div>
        </section>
      ) : (
        <section className="strength-hero">
          <div>
            <p className="strength-kicker">Strength training</p>
            <h1 className="strength-title">Workouts</h1>
            <p className="strength-lede">
              Log sets, reps, RPE and rest — offline-safe with automatic sync. Track personal records,
              volume, muscle-group sets and progression suggestions.
            </p>
          </div>
          <div className="strength-hero-actions">{actions}</div>
        </section>
      )}

      {notice && (
        <div className="strength-notice" role="status">
          <Icon name="info" size={16} /> {notice}
          <button type="button" className="strength-link-btn" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      {draft && (
        <section className="strength-card strength-draft-card" aria-label="Unfinished workout">
          <div className="strength-draft-info">
            <span className="strength-pending-pill"><Icon name="clock" size={12} /> Draft saved on this device</span>
            <h2>{draft.session.name}</h2>
            <p>
              {formatDateMedium(draft.localDate)} · {draft.session.exercises.length} exercise{draft.session.exercises.length === 1 ? '' : 's'}
              {draft.session.exercises.length > 0 ? ` · ${draft.session.exercises.reduce((n, ex) => n + ex.sets.length, 0)} sets` : ''}
            </p>
          </div>
          <div className="strength-inline-actions">
            <Link to="/strength/start?resume=1" className="strength-primary-btn">
              <Icon name="play" size={16} /> Resume
            </Link>
            <button type="button" className="strength-danger-btn" onClick={() => void discardDraft()}>
              Discard
            </button>
          </div>
        </section>
      )}

      <section className="strength-stats-grid" aria-label="Training summary">
        <div className="strength-stat-card">
          <span className="strength-stat-label">Workouts</span>
          <strong className="strength-stat-value">{totals.sessions}</strong>
          <span className="strength-stat-sub">{totals.activeDays} active day{totals.activeDays === 1 ? '' : 's'}</span>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Working sets</span>
          <strong className="strength-stat-value">{totals.workingSets}</strong>
          <span className="strength-stat-sub">{totals.totalSets} total sets</span>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Volume</span>
          <strong className="strength-stat-value">{formatVolumeKg(totals.volumeKg, units)}</strong>
          <span className="strength-stat-sub">working + drop/failure</span>
        </div>
        <div className="strength-stat-card">
          <span className="strength-stat-label">Time training</span>
          <strong className="strength-stat-value">{formatDuration(totals.durationSec)}</strong>
          <span className="strength-stat-sub">all logged sessions</span>
        </div>
      </section>

      {recentPRs.length > 0 && (
        <section className="strength-card" aria-labelledby="strength-prs-heading">
          <div className="strength-card-head">
            <h2 id="strength-prs-heading" className="strength-card-title"><Icon name="flag" size={17} /> Personal records</h2>
            <Link to="/strength/progress" className="strength-link-btn">All progress →</Link>
          </div>
          <ul className="strength-pr-list">
            {recentPRs.map(pr => (
              <li key={pr.exerciseId} className="strength-pr-row">
                <div>
                  <strong>{pr.exerciseName}</strong>
                  <span className="strength-muted">{pr.heaviestDate ? formatDateMedium(pr.heaviestDate) : ''}</span>
                </div>
                <div className="strength-pr-values">
                  <span>{formatWeightKg(pr.heaviestWeightKg, units)} × {pr.heaviestReps ?? '—'}</span>
                  {pr.bestE1Rm !== null && <span className="strength-muted">e1RM {formatWeightKg(pr.bestE1Rm, units)}</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="strength-card" aria-labelledby="strength-history-heading">
        <div className="strength-card-head">
          <h2 id="strength-history-heading" className="strength-card-title"><Icon name="calendar" size={17} /> History</h2>
          <Link to="/strength/start" className="strength-link-btn">+ Log a workout</Link>
        </div>
        {error && (
          <p className="strength-error" role="alert">
            <Icon name="alert" size={15} /> {error}
            <button type="button" className="strength-link-btn" onClick={() => void refresh(true)}>Retry</button>
          </p>
        )}
        {loading ? (
          <p className="strength-muted" role="status">Loading workouts…</p>
        ) : sessions.length === 0 ? (
          <div className="strength-empty">
            <p>No strength workouts logged yet.</p>
            <p className="strength-muted">Start a blank workout, pick a template, or launch one from your planner day.</p>
            <div className="strength-inline-actions">
              <Link to="/strength/start" className="strength-primary-btn"><Icon name="plus" size={16} /> Start workout</Link>
              <Link to="/strength/templates" className="strength-secondary-btn">Browse templates</Link>
            </div>
          </div>
        ) : (
          <ul className="strength-session-list">
            {sessions.map(session => {
              const summary = summarizeSession(session)
              return (
                <li key={session.id} className="strength-session-row">
                  <Link to={`/strength/session/${session.id}`} className="strength-session-link">
                    <div className="strength-session-main">
                      <span className="strength-session-date">{formatDateMedium(session.localDate)}</span>
                      <strong className="strength-session-name">{session.name}</strong>
                      <span className="strength-session-meta">
                        {summary.exercises} exercise{summary.exercises === 1 ? '' : 's'} · {summary.workingSets} working sets · {formatVolumeKg(summary.volumeKg, units)} · {formatDuration(session.durationSec)}
                      </span>
                      <span className="strength-session-tags">
                        {session.isDeload && <span className="strength-tag strength-tag--deload">Deload</span>}
                        {session.source === 'template' && <span className="strength-tag">Template</span>}
                        {session.pending && <span className="strength-pending-pill"><Icon name="cloud-off" size={12} /> Pending sync</span>}
                      </span>
                    </div>
                    <Icon name="chevron-right" size={18} />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
