import { useEffect, useId, useRef, useState } from 'react'
import { formatPace, paceSecondsPerKm, validateRunLogInput, type RunLog } from '../../lib/runLogs'
import type { ActivityType } from '../../lib/running/activityRecord'
import Icon from '../../components/Icon'

export interface RunFormValue {
  activityType: ActivityType
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
}

interface RunFormProps {
  title: string
  titleWalk?: string
  /** Shown under the title, e.g. the planned session. */
  subtitle?: string
  subtitleWalk?: string
  /** Fixed date for plan sessions; omit to let the user pick (today or earlier). */
  fixedDate?: string
  today: string
  initial?: Partial<RunLog> | null
  initialActivityType?: ActivityType
  submitLabel: string
  submitLabelWalk?: string
  /** Plan sessions may be saved with no numbers (just ticked); free runs need one. */
  requireMeasure: boolean
  onSubmit: (value: RunFormValue) => Promise<void>
  onClose: () => void
}

const fieldStyle: React.CSSProperties = {
  width: '100%', minHeight: 44, padding: '10px 14px', borderRadius: 14,
  border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text-primary)',
  fontSize: 15, fontFamily: 'inherit',
}

const labelStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, fontWeight: 700,
  color: 'var(--text-secondary)',
}

/** Modal form for logging a run (free or plan session). Native <dialog> for focus and Escape. */
export default function RunForm({
  title, titleWalk, subtitle, subtitleWalk, fixedDate, today, initial, initialActivityType, submitLabel, submitLabelWalk, requireMeasure, onSubmit, onClose,
}: RunFormProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const typeLocked = Boolean(fixedDate) || initial != null
  const [activityType, setActivityType] = useState<ActivityType>(fixedDate ? 'run' : initialActivityType ?? 'run')
  const [date, setDate] = useState(fixedDate ?? initial?.date ?? today)
  const [distanceKm, setDistanceKm] = useState(typeof initial?.distanceM === 'number' ? String(Math.round(initial.distanceM / 10) / 100) : '')
  const [minutes, setMinutes] = useState(typeof initial?.durationS === 'number' ? String(Math.round((initial.durationS / 60) * 10) / 10) : '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  const preview = validateRunLogInput({ distanceKm, minutes, notes })
  const pace = preview.ok ? formatPace(paceSecondsPerKm(preview.value)) : ''

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const result = validateRunLogInput({ distanceKm, minutes, notes })
    if (!result.ok) { setError(result.error); return }
    if (requireMeasure && result.value.distanceM === null && result.value.durationS === null) {
      setError('Add a distance or a duration.')
      return
    }
    if (!fixedDate && (!date || date > today)) { setError('Choose today or an earlier date.'); return }
    setError(null)
    setWorking(true)
    try {
      await onSubmit({ activityType, date, ...result.value })
      onClose()
    } catch {
      // The caller shows a toast; keep the form open so nothing typed is lost.
      setWorking(false)
    }
  }

  const shownTitle = activityType === 'walk' && titleWalk ? titleWalk : title
  const shownSubtitle = activityType === 'walk' && subtitleWalk ? subtitleWalk : subtitle
  const shownSubmit = activityType === 'walk' && submitLabelWalk ? submitLabelWalk : submitLabel

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!working) onClose() }}
      onClick={(event) => { if (event.target === ref.current && !working) onClose() }}
      style={{
        width: 'min(460px, calc(100vw - 24px))', padding: 0, border: '1px solid var(--border)',
        borderRadius: 24, background: 'var(--surface)', color: 'var(--text-primary)', boxShadow: 'var(--shadow)',
      }}
    >
      <form onSubmit={(event) => void submit(event)} style={{ padding: '20px 20px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h2 id={titleId} className="display" style={{ margin: 0, fontSize: 20 }}>{shownTitle}</h2>
          {shownSubtitle && <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>{shownSubtitle}</p>}
        </div>

        {!typeLocked && (
          <div role="group" aria-label="Activity type" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {(['run', 'walk'] as const).map(type => (
              <button
                key={type}
                type="button"
                aria-pressed={activityType === type}
                onClick={() => setActivityType(type)}
                style={{
                  minHeight: 44, borderRadius: 14, border: 'none', fontWeight: 700, fontSize: 13, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  fontFamily: 'inherit', cursor: 'pointer',
                  background: activityType === type ? 'var(--green)' : 'var(--bg-input)',
                  color: activityType === type ? 'var(--on-accent)' : 'var(--text-primary)',
                }}
              >
                <><Icon name={type === 'run' ? 'running' : 'walk'} size={16} /> {type === 'run' ? 'Run' : 'Walk'}</>
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: fixedDate ? '1fr 1fr' : '1fr', gap: 10 }}>
          {!fixedDate && (
            <label style={labelStyle}>
              Date
              <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} style={fieldStyle} required />
            </label>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, gridColumn: '1 / -1' }}>
            <label style={labelStyle}>
              Distance (km)
              <input inputMode="decimal" value={distanceKm} onChange={(event) => setDistanceKm(event.target.value)} placeholder="e.g. 5" style={fieldStyle} />
            </label>
            <label style={labelStyle}>
              Time (minutes)
              <input inputMode="decimal" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="e.g. 28" style={fieldStyle} />
            </label>
          </div>
        </div>

        {pace && <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>Average pace {pace}</p>}

        <label style={labelStyle}>
          Notes (optional)
          <textarea rows={3} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Route, how it felt…" style={{ ...fieldStyle, resize: 'vertical' }} />
        </label>

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--red)', fontWeight: 600 }}>{error}</p>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} disabled={working} style={{ minHeight: 44, padding: '10px 18px', borderRadius: 999, border: 'none', background: 'var(--bg-input)', color: 'var(--text-primary)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            Cancel
          </button>
          <button type="submit" disabled={working} style={{ minHeight: 44, padding: '10px 18px', borderRadius: 999, border: 'none', background: 'var(--green)', color: 'var(--on-accent)', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
            {working ? 'Saving…' : shownSubmit}
          </button>
        </div>
      </form>
    </dialog>
  )
}
