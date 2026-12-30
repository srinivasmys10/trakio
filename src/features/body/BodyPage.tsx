import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useUnits } from '../../hooks/useUnits'
import { formatDateMedium, localISO } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import {
  BODY_METRICS, MAX_BODY_NOTE_LENGTH, bodyMetricDefinition, bodyMetricDisplayUnit,
  bodyValueFromDisplay, bodyValueToDisplay, formatBodyValue, isBodyMetric,
  metricCanonicalUnit, metricTrend, sortBodyMeasurements,
  validateBodyMeasurementInput,
} from '../../lib/bodyMetrics'
import {
  deleteBodyMeasurement, loadBodyMeasurements, newBodyMeasurementId, saveBodyMeasurement,
} from '../../lib/bodyMeasurements'
import type { BodyMeasurement, BodyMetric, BodySide } from '../../types'
import './bodyPage.css'

function displayInputNumber(metric: BodyMetric, canonicalValue: number, units: ReturnType<typeof useUnits>): string {
  const value = bodyValueToDisplay(metric, canonicalValue, units)
  return String(Math.round(value * 100) / 100)
}

function fieldLabel(metric: BodyMetric): string {
  return bodyMetricDefinition(metric).label
}

function TrendChart({ measurements, metric, units }: {
  measurements: BodyMeasurement[]
  metric: BodyMetric
  units: ReturnType<typeof useUnits>
}) {
  const trend = useMemo(() => metricTrend(measurements, metric), [measurements, metric])
  const unitLabel = bodyMetricDisplayUnit(metric, units)
  if (trend.series.length < 2 || !trend.latest) {
    return (
      <div className="body-trend-empty">
        Add at least two {fieldLabel(metric).toLowerCase()} entries to see a trend.
      </div>
    )
  }

  const values = trend.series.map(item => bodyValueToDisplay(metric, item.value, units))
  const min = Math.min(...values)
  const max = Math.max(...values)
  const spread = max - min || Math.max(1, max * 0.05)
  const width = 320
  const height = 110
  const padX = 12
  const padY = 14
  const points = values.map((value, index) => {
    const x = padX + (index * (width - padX * 2)) / (values.length - 1)
    const y = height - padY - ((value - min) / spread) * (height - padY * 2)
    return { x, y }
  })
  const latestText = formatBodyValue(metric, trend.latest.value, units, 1, trend.latest.secondary_value)
  const deltaText = trend.delta === null
    ? null
    : `${trend.delta > 0 ? '+' : ''}${formatBodyValue(metric, trend.delta, units)}`
  const ariaLabel = trend.delta === null
    ? `${fieldLabel(metric)} trend over ${values.length} entries. Latest ${latestText}.`
    : `${fieldLabel(metric)} trend over ${values.length} entries. Latest ${latestText}, change ${deltaText} from previous.`

  return (
    <div className="body-trend">
      <div className="body-trend-head">
        <div>
          <div className="body-trend-label">Latest {fieldLabel(metric).toLowerCase()}</div>
          <div className="body-trend-latest">{latestText}</div>
        </div>
        {deltaText && (
          <div className="body-trend-delta" data-direction={trend.delta! > 0 ? 'up' : trend.delta! < 0 ? 'down' : 'flat'}>
            {deltaText} vs previous
          </div>
        )}
      </div>
      <svg
        className="body-trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="none"
      >
        <polyline
          points={points.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((point, index) => (
          <circle key={trend.series[index].id} cx={point.x} cy={point.y} r="3.5" fill="currentColor" />
        ))}
      </svg>
      <div className="body-trend-axis">
        <span>{formatDateMedium(trend.series[0].measured_on)}</span>
        <span>{unitLabel}</span>
        <span>{formatDateMedium(trend.series[trend.series.length - 1].measured_on)}</span>
      </div>
    </div>
  )
}

export default function BodyPage() {
  const id = useId()
  const units = useUnits()
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [metric, setMetric] = useState<BodyMetric>('bodyweight')
  const [measuredOn, setMeasuredOn] = useState(() => localISO(new Date()))
  const [value, setValue] = useState('')
  const [secondary, setSecondary] = useState('')
  const [side, setSide] = useState<BodySide | ''>('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [filterMetric, setFilterMetric] = useState<BodyMetric | 'all'>('all')
  const [chartMetric, setChartMetric] = useState<BodyMetric>('bodyweight')

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const list = await loadBodyMeasurements()
      setMeasurements(list)
      setLoadError('')
    } catch (e: unknown) {
      setLoadError(toErrorMessage(e, 'Could not load your measurements. Please try again.'))
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh(true)
    const onSynced = () => { void refresh() }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [refresh])

  const definition = bodyMetricDefinition(metric)
  const displayUnit = bodyMetricDisplayUnit(metric, units)
  const visible = useMemo(
    () => filterMetric === 'all'
      ? measurements
      : measurements.filter(item => item.metric === filterMetric),
    [measurements, filterMetric],
  )

  const resetForm = () => {
    setEditingId(null)
    setMetric('bodyweight')
    setMeasuredOn(localISO(new Date()))
    setValue('')
    setSecondary('')
    setSide('')
    setNote('')
    setFormError('')
  }

  const startEdit = (item: BodyMeasurement) => {
    setEditingId(item.id)
    setMetric(item.metric)
    setMeasuredOn(item.measured_on)
    setValue(displayInputNumber(item.metric, item.value, units))
    setSecondary(item.secondary_value === null ? '' : String(item.secondary_value))
    setSide(item.side ?? '')
    setNote(item.note ?? '')
    setFormError('')
    setActionError('')
    setChartMetric(item.metric)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError('')
    const numeric = Number(value.replace(',', '.'))
    if (!value.trim() || !Number.isFinite(numeric)) {
      setFormError('Enter a valid number.')
      return
    }
    if (!measuredOn) {
      setFormError('Choose a date.')
      return
    }
    const canonical = bodyValueFromDisplay(metric, numeric, units)
    let parsedSecondary: number | null = null
    if (metric === 'blood_pressure') {
      const n = Number(secondary.replace(',', '.'))
      if (!secondary.trim() || !Number.isFinite(n)) {
        setFormError('Enter a diastolic value.')
        return
      }
      parsedSecondary = n
    }
    const input = {
      id: editingId ?? newBodyMeasurementId(),
      measured_on: measuredOn,
      metric,
      value: canonical,
      secondary_value: parsedSecondary,
      unit: metricCanonicalUnit(metric),
      side: definition.sided && side ? side : null,
      note: note.trim() ? note.trim() : null,
    }
    const validation = validateBodyMeasurementInput(input)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    try {
      const saved = await saveBodyMeasurement(input)
      setMeasurements(current => sortBodyMeasurements([
        ...current.filter(item => item.id !== saved.id),
        saved,
      ]))
      setChartMetric(metric)
      resetForm()
    } catch (e: unknown) {
      setFormError(toErrorMessage(e, 'Could not save your measurement. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (item: BodyMeasurement) => {
    setDeletingId(item.id)
    setActionError('')
    try {
      await deleteBodyMeasurement(item.id)
      setMeasurements(current => current.filter(entry => entry.id !== item.id))
      if (editingId === item.id) resetForm()
      setConfirmDeleteId(null)
    } catch (e: unknown) {
      setActionError(toErrorMessage(e, 'Could not delete that measurement. Please try again.'))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="body-page">
      <Link to="/workout" className="body-back">
        <Icon name="arrow-left" size={17} /> Back to planner
      </Link>

      <section className="body-hero" aria-labelledby={`${id}-title`}>
        <p className="body-kicker">Body tracking, stored canonically</p>
        <h2 id={`${id}-title`} className="body-title">Body measurements</h2>
        <p className="body-lede">
          Log bodyweight and tape measurements over time. Values are stored in kg / cm / % and shown in your chosen
          units. This is personal tracking information, not medical advice.
        </p>
      </section>

      <div className="body-grid">
        <section className="body-card" aria-labelledby={`${id}-add`}>
          <h3 id={`${id}-add`} className="body-card-title">
            <Icon name={editingId ? 'edit' : 'plus'} size={17} />
            {editingId ? 'Edit measurement' : 'Add measurement'}
          </h3>
          <form className="body-form" onSubmit={e => void handleSubmit(e)}>
            <div className="body-field-row">
              <label className="body-field" htmlFor={`${id}-metric`}>
                <span className="body-field-label">Measurement</span>
                <select
                  id={`${id}-metric`}
                  value={metric}
                  onChange={e => {
                    const next = isBodyMetric(e.target.value) ? e.target.value : 'bodyweight'
                    setMetric(next)
                    setChartMetric(next)
                    if (!editingId) {
                      setValue('')
                      setSecondary('')
                      setSide('')
                    }
                  }}
                >
                  {BODY_METRICS.map(item => (
                    <option key={item} value={item}>{bodyMetricDefinition(item).label}</option>
                  ))}
                </select>
              </label>
              <label className="body-field" htmlFor={`${id}-date`}>
                <span className="body-field-label">Date</span>
                <input
                  id={`${id}-date`}
                  type="date"
                  value={measuredOn}
                  max="2100-01-01"
                  min="1900-01-01"
                  onChange={e => setMeasuredOn(e.target.value)}
                />
              </label>
            </div>

            <label className="body-field" htmlFor={`${id}-value`}>
              <span className="body-field-label">Value ({displayUnit})</span>
              <span className="body-input-unit">
                <input
                  id={`${id}-value`}
                  type="number"
                  inputMode="decimal"
                  value={value}
                  min={0}
                  step={definition.step}
                  placeholder={definition.placeholder}
                  onChange={e => setValue(e.target.value)}
                  autoComplete="off"
                />
                <span aria-hidden="true">{displayUnit}</span>
              </span>
            </label>

            {metric === 'blood_pressure' && (
              <label className="body-field" htmlFor={`${id}-secondary`}>
                <span className="body-field-label">Diastolic (mmHg)</span>
                <input
                  id={`${id}-secondary`}
                  type="number"
                  inputMode="numeric"
                  value={secondary}
                  min={30}
                  max={180}
                  step={1}
                  placeholder="e.g. 80"
                  onChange={e => setSecondary(e.target.value)}
                  autoComplete="off"
                />
              </label>
            )}

            {definition.sided && (
              <label className="body-field" htmlFor={`${id}-side`}>
                <span className="body-field-label">Side (optional)</span>
                <select
                  id={`${id}-side`}
                  value={side}
                  onChange={e => setSide(e.target.value === 'left' || e.target.value === 'right' ? e.target.value : '')}
                >
                  <option value="">No side</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
              </label>
            )}

            <label className="body-field" htmlFor={`${id}-note`}>
              <span className="body-field-label">Note (optional)</span>
              <input
                id={`${id}-note`}
                type="text"
                value={note}
                maxLength={MAX_BODY_NOTE_LENGTH}
                placeholder="e.g. morning, after training"
                onChange={e => setNote(e.target.value)}
                autoComplete="off"
              />
            </label>

            {formError && (
              <p className="body-error" role="alert"><Icon name="alert" size={15} /> {formError}</p>
            )}

            <div className="body-form-actions">
              <button type="submit" className="body-primary-btn" disabled={saving}>
                <Icon name={saving ? 'refresh' : 'check'} size={17} />
                {saving ? 'Saving…' : editingId ? 'Update measurement' : 'Save measurement'}
              </button>
              {editingId && (
                <button type="button" className="body-secondary-btn" onClick={resetForm} disabled={saving}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="body-card" aria-labelledby={`${id}-trend`}>
          <div className="body-card-head">
            <h3 id={`${id}-trend`} className="body-card-title"><Icon name="target" size={17} /> Trend</h3>
            <label className="body-inline-select" htmlFor={`${id}-chart-metric`}>
              <span className="sr-only">Trend metric</span>
              <select
                id={`${id}-chart-metric`}
                value={chartMetric}
                onChange={e => setChartMetric(isBodyMetric(e.target.value) ? e.target.value : 'bodyweight')}
              >
                {BODY_METRICS.map(item => (
                  <option key={item} value={item}>{bodyMetricDefinition(item).label}</option>
                ))}
              </select>
            </label>
          </div>
          <TrendChart measurements={measurements} metric={chartMetric} units={units} />
        </section>
      </div>

      <section className="body-card" aria-labelledby={`${id}-history`}>
        <div className="body-card-head">
          <h3 id={`${id}-history`} className="body-card-title"><Icon name="calendar" size={17} /> History</h3>
          <label className="body-inline-select" htmlFor={`${id}-filter`}>
            <span className="sr-only">Filter history by measurement</span>
            <select
              id={`${id}-filter`}
              value={filterMetric}
              onChange={e => setFilterMetric(isBodyMetric(e.target.value) ? e.target.value : 'all')}
            >
              <option value="all">All measurements</option>
              {BODY_METRICS.map(item => (
                <option key={item} value={item}>{bodyMetricDefinition(item).label}</option>
              ))}
            </select>
          </label>
        </div>

        {loadError && (
          <p className="body-error" role="alert">
            <Icon name="alert" size={15} /> {loadError}
            <button type="button" className="body-link-btn" onClick={() => void refresh(true)}>Retry</button>
          </p>
        )}
        {actionError && (
          <p className="body-error" role="alert"><Icon name="alert" size={15} /> {actionError}</p>
        )}

        {loading ? (
          <p className="body-muted" role="status">Loading measurements…</p>
        ) : visible.length === 0 ? (
          <p className="body-muted">No measurements yet. Add one above to start tracking.</p>
        ) : (
          <ul className="body-history" aria-label="Measurement history">
            {visible.map(item => (
              <li key={item.id} className="body-history-item">
                <div className="body-history-main">
                  <span className="body-history-date">{formatDateMedium(item.measured_on)}</span>
                  <span className="body-history-metric">{fieldLabel(item.metric)}{item.side ? ` · ${item.side}` : ''}</span>
                  {item.pending && (
                    <span className="body-pending-pill"><Icon name="cloud-off" size={12} /> Pending sync</span>
                  )}
                  {item.note && <span className="body-history-note">{item.note}</span>}
                </div>
                <div className="body-history-side">
                  <strong className="body-history-value">{formatBodyValue(item.metric, item.value, units, 1, item.secondary_value)}</strong>
                  <div className="body-history-actions">
                    <button
                      type="button"
                      className="body-icon-btn"
                      aria-label={`Edit ${fieldLabel(item.metric)} from ${item.measured_on}`}
                      title="Edit measurement"
                      onClick={() => startEdit(item)}
                    ><Icon name="edit" size={16} /></button>
                    <button
                      type="button"
                      className="body-icon-btn body-icon-btn--danger"
                      aria-label={`Delete ${fieldLabel(item.metric)} from ${item.measured_on}`}
                      title="Delete measurement"
                      onClick={() => { setConfirmDeleteId(item.id); setActionError('') }}
                      disabled={deletingId === item.id}
                    ><Icon name="trash" size={16} /></button>
                  </div>
                </div>
                {confirmDeleteId === item.id && (
                  <div className="body-confirm" role="alertdialog" aria-label="Confirm delete measurement">
                    <span>Delete this {fieldLabel(item.metric).toLowerCase()} entry?</span>
                    <button
                      type="button"
                      className="body-danger-btn"
                      onClick={() => void handleDelete(item)}
                      disabled={deletingId === item.id}
                    >{deletingId === item.id ? 'Deleting…' : 'Delete'}</button>
                    <button
                      type="button"
                      className="body-secondary-btn"
                      onClick={() => setConfirmDeleteId(null)}
                      disabled={deletingId === item.id}
                    >Cancel</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
