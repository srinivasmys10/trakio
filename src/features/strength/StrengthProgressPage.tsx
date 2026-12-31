import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useUnits } from '../../hooks/useUnits'
import { formatDateMedium } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { loadExerciseLibrary } from '../../lib/exerciseLibrary'
import { loadStrengthSessions } from '../../lib/strengthSessions'
import {
  computePRs, formatRelativeStrength, muscleSets, relativeStrength, summarizeSession, totalStats, trendSeries,
  type TrendPoint,
} from '../../lib/strengthStats'
import { formatDuration } from '../../lib/strengthModel'
import { formatVolumeKg, formatWeightKg } from '../../lib/strengthFormat'
import { loadBodyMeasurements } from '../../lib/bodyMeasurements'
import {
  PROGRESSION_KIND_DESCRIPTIONS, PROGRESSION_KIND_LABELS, PROGRESSION_LIMITS, PROGRESSION_RULE_KINDS,
  configForRule, resolveRuleConfig, sanitizeRuleConfig, suggestProgression, validateProgressionRuleConfig,
} from '../../lib/progression'
import { deleteProgressionRule, loadProgressionRules, saveProgressionRule } from '../../lib/progressionRules'
import { muscleName } from '../../lib/muscles'
import type {
  BodyMeasurement, ExerciseLibraryItem, ProgressionRule, ProgressionRuleKind, StrengthSession,
} from '../../types'
import './strength.css'

function TrendChart({ points, units }: { points: TrendPoint[]; units: ReturnType<typeof useUnits> }) {
  if (points.length < 2) {
    return (
      <div className="strength-trend-empty">
        Log at least two workouts to see a volume trend.
      </div>
    )
  }
  const values = points.map(point => point.volumeKg)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const spread = max - min || Math.max(1, max * 0.05)
  const width = 360
  const height = 120
  const padX = 12
  const padY = 14
  const coords = values.map((value, index) => ({
    x: padX + (index * (width - padX * 2)) / (values.length - 1),
    y: height - padY - ((value - min) / spread) * (height - padY * 2),
  }))
  const last = points[points.length - 1]
  return (
    <div className="strength-trend">
      <svg
        className="strength-trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Session volume trend over ${points.length} training days. Latest ${formatVolumeKg(last.volumeKg, units)}.`}
        preserveAspectRatio="none"
      >
        <polyline
          points={coords.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((point, index) => (
          <circle key={points[index].date} cx={point.x} cy={point.y} r="3.5" fill="currentColor" />
        ))}
      </svg>
      <div className="strength-trend-axis">
        <span>{formatDateMedium(points[0].date)}</span>
        <span>Volume per day</span>
        <span>{formatDateMedium(last.date)}</span>
      </div>
    </div>
  )
}

function latestBodyweight(measurements: readonly BodyMeasurement[]): number | null {
  const rows = measurements
    .filter(item => item.metric === 'bodyweight')
    .sort((a, b) => b.measured_on.localeCompare(a.measured_on))
  return rows.length > 0 ? rows[0].value : null
}

interface RuleFormState {
  exerciseId: number
  exerciseName: string
  kind: ProgressionRuleKind
  incrementKg: string
  minReps: string
  maxReps: string
  targetSets: string
  targetReps: string
  deloadPercent: string
  rationale: string
}

function ruleToForm(exerciseId: number, exerciseName: string, rule: ProgressionRule | undefined): RuleFormState {
  const kind = rule?.kind ?? 'double'
  const resolved = resolveRuleConfig(kind, rule?.config)
  return {
    exerciseId,
    exerciseName,
    kind,
    incrementKg: String(resolved.incrementKg),
    minReps: String(resolved.minReps),
    maxReps: String(resolved.maxReps),
    targetSets: String(resolved.targetSets),
    targetReps: String(resolved.targetReps),
    deloadPercent: String(resolved.deloadPercent),
    rationale: rule?.config.rationale ?? '',
  }
}

export default function StrengthProgressPage() {
  const id = useId()
  const units = useUnits()
  const [sessions, setSessions] = useState<StrengthSession[]>([])
  const [rules, setRules] = useState<ProgressionRule[]>([])
  const [library, setLibrary] = useState<ExerciseLibraryItem[]>([])
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<RuleFormState | null>(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const [loadedSessions, loadedRules, loadedLibrary, loadedMeasurements] = await Promise.all([
        loadStrengthSessions(),
        loadProgressionRules().catch(() => [] as ProgressionRule[]),
        loadExerciseLibrary().catch(() => [] as ExerciseLibraryItem[]),
        loadBodyMeasurements().catch(() => [] as BodyMeasurement[]),
      ])
      setSessions(loadedSessions)
      setRules(loadedRules)
      setLibrary(loadedLibrary)
      setMeasurements(loadedMeasurements)
      setError('')
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not load your progress. Please try again.'))
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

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

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const totals = useMemo(() => totalStats(sessions), [sessions])
  const prs = useMemo(() => computePRs(sessions), [sessions])
  const trend = useMemo(() => trendSeries(sessions).slice(-30), [sessions])
  const bodyweight = useMemo(() => latestBodyweight(measurements), [measurements])
  const exercisesById = useMemo(() => new Map(library.map(item => [item.id, item])), [library])
  const muscles = useMemo(() => muscleSets(sessions, exercisesById), [sessions, exercisesById])
  const maxMuscleSets = muscles.length > 0 ? muscles[0].sets : 0

  const recentSessions = useMemo(
    () => [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 8),
    [sessions],
  )

  const ruleFor = (exerciseId: number) => rules.find(rule => rule.exerciseId === exerciseId)

  const prRows = useMemo(() => {
    return prs
      .filter(pr => pr.heaviestWeightKg !== null || pr.bestE1Rm !== null)
      .map(pr => {
        const rule = ruleFor(pr.exerciseId)
        const suggestion = suggestProgression(pr.exerciseId, pr.exerciseName, sessions, rule)
        return { pr, rule, suggestion }
      })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prs, rules, sessions])

  const openRuleForm = (exerciseId: number, exerciseName: string) => {
    setForm(ruleToForm(exerciseId, exerciseName, ruleFor(exerciseId)))
    setFormError('')
  }

  const handleSaveRule = async (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    setFormError('')
    const config = sanitizeRuleConfig(configForRule(form.kind, {
      incrementKg: Number(form.incrementKg),
      minReps: Number(form.minReps),
      maxReps: Number(form.maxReps),
      targetSets: Number(form.targetSets),
      targetReps: Number(form.targetReps),
      deloadPercent: Number(form.deloadPercent),
      rationale: form.rationale.trim() || undefined,
    }))
    const validation = validateProgressionRuleConfig(form.kind, config)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    try {
      await saveProgressionRule({ exerciseId: form.exerciseId, kind: form.kind, config })
      setForm(null)
      setNotice('Progression rule saved.')
      await refresh()
    } catch (e: unknown) {
      setFormError(toErrorMessage(e, 'Could not save that progression rule. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteRule = async (exerciseId: number) => {
    setSaving(true)
    setFormError('')
    try {
      await deleteProgressionRule(exerciseId)
      setForm(null)
      setNotice('Progression rule removed. Default suggestions apply.')
      await refresh()
    } catch (e: unknown) {
      setFormError(toErrorMessage(e, 'Could not remove that progression rule. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="strength-page">
      <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to workouts</Link>
      <section className="strength-hero">
        <div>
          <p className="strength-kicker">Strength analytics</p>
          <h1 className="strength-title">Progress &amp; PRs</h1>
          <p className="strength-lede">
            Working-set records, training volume, muscle-group sets and next-session progression suggestions
            based on your logged history.
          </p>
        </div>
      </section>

      {notice && (
        <div className="strength-notice" role="status">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      {error && (
        <p className="strength-error" role="alert">
          <Icon name="alert" size={15} /> {error}
          <button type="button" className="strength-link-btn" onClick={() => void refresh(true)}>Retry</button>
        </p>
      )}

      {loading ? (
        <p className="strength-muted" role="status">Loading progress…</p>
      ) : sessions.length === 0 ? (
        <div className="strength-card strength-empty">
          <p>No strength workouts yet.</p>
          <p className="strength-muted">Finish a workout to see PRs, volume and progression suggestions here.</p>
          <div className="strength-inline-actions">
            <Link to="/strength/start" className="strength-primary-btn"><Icon name="plus" size={16} /> Start workout</Link>
            <Link to="/strength/templates" className="strength-secondary-btn">Browse templates</Link>
          </div>
        </div>
      ) : (
        <>
          <section className="strength-stats-grid" aria-label="All-time totals">
            <div className="strength-stat-card">
              <span className="strength-stat-label">Workouts</span>
              <strong className="strength-stat-value">{totals.sessions}</strong>
              <span className="strength-stat-sub">{totals.activeDays} active day{totals.activeDays === 1 ? '' : 's'}</span>
            </div>
            <div className="strength-stat-card">
              <span className="strength-stat-label">Total volume</span>
              <strong className="strength-stat-value">{formatVolumeKg(totals.volumeKg, units)}</strong>
              <span className="strength-stat-sub">working + drop/failure</span>
            </div>
            <div className="strength-stat-card">
              <span className="strength-stat-label">Working sets</span>
              <strong className="strength-stat-value">{totals.workingSets}</strong>
              <span className="strength-stat-sub">{totals.totalSets} total sets</span>
            </div>
            <div className="strength-stat-card">
              <span className="strength-stat-label">Avg session</span>
              <strong className="strength-stat-value">{formatDuration(Math.round(totals.durationSec / Math.max(1, totals.sessions)))}</strong>
              <span className="strength-stat-sub">time training</span>
            </div>
          </section>

          <div className="strength-progress-grid">
            <section className="strength-card" aria-labelledby={`${id}-trend`}>
              <div className="strength-card-head">
                <h2 id={`${id}-trend`} className="strength-card-title"><Icon name="target" size={17} /> Volume trend</h2>
                <span className="strength-muted">Last {trend.length} training day{trend.length === 1 ? '' : 's'}</span>
              </div>
              <TrendChart points={trend} units={units} />
            </section>

            <section className="strength-card" aria-labelledby={`${id}-muscles`}>
              <div className="strength-card-head">
                <h2 id={`${id}-muscles`} className="strength-card-title"><Icon name="workout" size={17} /> Working sets by muscle</h2>
                {bodyweight !== null && (
                  <Link to="/body" className="strength-link-btn">
                    Latest bodyweight {formatWeightKg(bodyweight, units)} →
                  </Link>
                )}
              </div>
              {muscles.length === 0 ? (
                <p className="strength-muted">
                  Add primary and secondary muscles to your exercises in the library to see muscle-group set counts.
                </p>
              ) : (
                <ul className="strength-muscle-list">
                  {muscles.map(item => (
                    <li key={item.muscle} className="strength-muscle-row">
                      <span className="strength-muscle-name">{muscleName(item.muscle)}</span>
                      <span className="strength-muscle-bar" aria-hidden="true">
                        <span
                          className="strength-muscle-fill"
                          style={{ width: `${maxMuscleSets > 0 ? Math.round((item.sets / maxMuscleSets) * 100) : 0}%` }}
                        />
                      </span>
                      <span className="strength-muscle-value">{Math.round(item.sets * 10) / 10} sets</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="strength-card" aria-labelledby={`${id}-prs`}>
            <div className="strength-card-head">
              <h2 id={`${id}-prs`} className="strength-card-title"><Icon name="flag" size={17} /> Personal records</h2>
              <span className="strength-muted">Working sets only · Epley e1RM</span>
            </div>
            {prRows.length === 0 ? (
              <p className="strength-muted">Log weighted working sets to set PRs.</p>
            ) : (
              <ul className="strength-pr-list">
                {prRows.map(({ pr, rule, suggestion }) => (
                  <li key={pr.exerciseId} className="strength-pr-card">
                    <div className="strength-pr-head">
                      <div>
                        <strong>{pr.exerciseName}</strong>
                        {rule && (
                          <span className="strength-tag">{PROGRESSION_KIND_LABELS[rule.kind]} rule</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="strength-secondary-btn strength-small-btn"
                        onClick={() => openRuleForm(pr.exerciseId, pr.exerciseName)}
                      >
                        <Icon name="edit" size={14} /> {rule ? 'Edit rule' : 'Set rule'}
                      </button>
                    </div>
                    <div className="strength-pr-grid">
                      <div>
                        <span className="strength-stat-label">Heaviest working set</span>
                        <strong>
                          {pr.heaviestWeightKg !== null
                            ? `${formatWeightKg(pr.heaviestWeightKg, units)} × ${pr.heaviestReps ?? '—'}`
                            : '—'}
                        </strong>
                        {pr.heaviestDate && <span className="strength-muted">{formatDateMedium(pr.heaviestDate)}</span>}
                      </div>
                      <div>
                        <span className="strength-stat-label">Best estimated 1RM</span>
                        <strong>{pr.bestE1Rm !== null ? formatWeightKg(pr.bestE1Rm, units) : '—'}</strong>
                        <span className="strength-muted">
                          {pr.bestE1RmWeightKg !== null && pr.bestE1RmReps !== null
                            ? `${formatWeightKg(pr.bestE1RmWeightKg, units)} × ${pr.bestE1RmReps}`
                            : ''}
                          {pr.bestE1RmDate ? ` · ${formatDateMedium(pr.bestE1RmDate)}` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="strength-stat-label">Relative strength</span>
                        <strong>{formatRelativeStrength(relativeStrength(pr.bestE1Rm, bodyweight))}</strong>
                        <span className="strength-muted">
                          {bodyweight !== null ? 'best e1RM ÷ bodyweight' : 'Add a bodyweight measurement'}
                        </span>
                      </div>
                    </div>
                    {suggestion && (
                      <div className="strength-suggestion">
                        <div>
                          <strong><Icon name="target" size={15} /> Next session suggestion</strong>
                          <span>{suggestion.nextTarget}</span>
                          <span className="strength-muted">{suggestion.rationale}</span>
                          {suggestion.suggestedDeload && (
                            <span className="strength-tag strength-tag--deload">Deload suggested · apply manually</span>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="strength-card" aria-labelledby={`${id}-recent`}>
            <div className="strength-card-head">
              <h2 id={`${id}-recent`} className="strength-card-title"><Icon name="calendar" size={17} /> Recent sessions</h2>
              <Link to="/workout?tab=strength" className="strength-link-btn">Full history →</Link>
            </div>
            <ul className="strength-session-list">
              {recentSessions.map(session => {
                const summary = summarizeSession(session)
                return (
                  <li key={session.id} className="strength-session-row">
                    <Link to={`/strength/session/${session.id}`} className="strength-session-link">
                      <div className="strength-session-main">
                        <span className="strength-session-date">{formatDateMedium(session.localDate)}</span>
                        <strong className="strength-session-name">{session.name}</strong>
                        <span className="strength-session-meta">
                          {summary.exercises} exercise{summary.exercises === 1 ? '' : 's'} · {summary.workingSets} working sets · {formatVolumeKg(summary.volumeKg, units)}
                        </span>
                      </div>
                      <Icon name="chevron-right" size={18} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}

      {form && (
        <div className="strength-modal-backdrop" role="presentation" onClick={() => { if (!saving) setForm(null) }}>
          <section
            className="strength-card strength-rule-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-rule-title`}
            onClick={event => event.stopPropagation()}
          >
            <div className="strength-card-head">
              <h2 id={`${id}-rule-title`} className="strength-card-title">
                <Icon name="target" size={17} /> Progression rule · {form.exerciseName}
              </h2>
              <button type="button" className="strength-link-btn" onClick={() => setForm(null)} disabled={saving}>Close</button>
            </div>
            <form className="strength-rule-form" onSubmit={e => void handleSaveRule(e)}>
              <label className="strength-field">
                <span className="strength-field-label">Rule type</span>
                <select
                  value={form.kind}
                  onChange={e => {
                    const kind = e.target.value as ProgressionRuleKind
                    setForm(current => {
                      if (!current) return current
                      const rule = ruleFor(current.exerciseId)
                      const next = ruleToForm(current.exerciseId, current.exerciseName, rule ? { ...rule, kind } : undefined)
                      return { ...next, kind }
                    })
                  }}
                >
                  {PROGRESSION_RULE_KINDS.map(kind => (
                    <option key={kind} value={kind}>{PROGRESSION_KIND_LABELS[kind]}</option>
                  ))}
                </select>
                <span className="strength-field-hint">{PROGRESSION_KIND_DESCRIPTIONS[form.kind]}</span>
              </label>
              <div className="strength-field-row strength-rule-fields">
                <label className="strength-field">
                  <span className="strength-field-label">Increment (kg)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={PROGRESSION_LIMITS.incrementKgMin}
                    max={PROGRESSION_LIMITS.incrementKgMax}
                    step="0.25"
                    value={form.incrementKg}
                    onChange={e => setForm({ ...form, incrementKg: e.target.value })}
                    required
                  />
                </label>
                <label className="strength-field">
                  <span className="strength-field-label">Deload percent</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={PROGRESSION_LIMITS.deloadPercentMin}
                    max={PROGRESSION_LIMITS.deloadPercentMax}
                    step="1"
                    value={form.deloadPercent}
                    onChange={e => setForm({ ...form, deloadPercent: e.target.value })}
                    required
                  />
                </label>
                <label className="strength-field">
                  <span className="strength-field-label">Min reps</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={PROGRESSION_LIMITS.repsMin}
                    max={PROGRESSION_LIMITS.repsMax}
                    step="1"
                    value={form.minReps}
                    onChange={e => setForm({ ...form, minReps: e.target.value })}
                    required
                  />
                </label>
                <label className="strength-field">
                  <span className="strength-field-label">Max reps</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={PROGRESSION_LIMITS.repsMin}
                    max={PROGRESSION_LIMITS.repsMax}
                    step="1"
                    value={form.maxReps}
                    onChange={e => setForm({ ...form, maxReps: e.target.value })}
                    required
                  />
                </label>
                <label className="strength-field">
                  <span className="strength-field-label">Target sets</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={PROGRESSION_LIMITS.setsMin}
                    max={PROGRESSION_LIMITS.setsMax}
                    step="1"
                    value={form.targetSets}
                    onChange={e => setForm({ ...form, targetSets: e.target.value })}
                    required
                  />
                </label>
                <label className="strength-field">
                  <span className="strength-field-label">Target reps</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={PROGRESSION_LIMITS.repsMin}
                    max={PROGRESSION_LIMITS.repsMax}
                    step="1"
                    value={form.targetReps}
                    onChange={e => setForm({ ...form, targetReps: e.target.value })}
                    required
                  />
                </label>
              </div>
              <label className="strength-field">
                <span className="strength-field-label">Note (optional)</span>
                <input
                  type="text"
                  maxLength={200}
                  value={form.rationale}
                  onChange={e => setForm({ ...form, rationale: e.target.value })}
                  placeholder="e.g. Add weight once all sets hit 8 reps"
                />
              </label>
              {formError && <p className="strength-error" role="alert"><Icon name="alert" size={15} /> {formError}</p>}
              <div className="strength-inline-actions">
                <button type="submit" className="strength-primary-btn" disabled={saving}>
                  {saving ? 'Saving…' : 'Save rule'}
                </button>
                {ruleFor(form.exerciseId) && (
                  <button
                    type="button"
                    className="strength-danger-btn"
                    onClick={() => void handleDeleteRule(form.exerciseId)}
                    disabled={saving}
                  >
                    Remove rule
                  </button>
                )}
                <button type="button" className="strength-secondary-btn" onClick={() => setForm(null)} disabled={saving}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
