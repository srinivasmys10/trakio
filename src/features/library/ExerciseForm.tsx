import { useId, useState, type FormEvent } from 'react'
import AudioRecorder from './AudioRecorder'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type ExerciseType,
} from '../../types'
import { toErrorMessage } from '../../lib/errors'

const inputStyle: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-input)',
  borderRadius: 16, color: 'var(--text-primary)', fontSize: 16,
  padding: '11px 14px', fontFamily: 'inherit',
  width: '100%', boxSizing: 'border-box',
}

interface ExerciseFormProps {
  initial?:  ExerciseLibraryItem
  saving:    boolean
  onSave:    (item: NewExerciseLibraryItem, blob: Blob | null) => Promise<void>
  onCancel:  () => void
}

export default function ExerciseForm({ initial, saving, onSave, onCancel }: ExerciseFormProps) {
  const idPrefix = useId()
  const [name,         setName]         = useState(initial?.name          ?? '')
  const [description,  setDescription]  = useState(initial?.description   ?? '')
  const [exType,       setExType]       = useState<ExerciseType>(initial?.exercise_type ?? 'upper_body')
  const [impactText,   setImpactText]   = useState((initial?.impact_areas ?? []).join(', '))
  const [sets,         setSets]         = useState(String(initial?.default_sets ?? 3))
  const [reps,         setReps]         = useState(initial?.default_reps   ?? '10')
  const [audioBlob,    setAudioBlob]    = useState<Blob | null>(null)
  const [clearAudio,   setClearAudio]   = useState(false)   // user wants to remove existing
  const [err,          setErr]          = useState('')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setErr('Name is required'); return }
    setErr('')

    const impactAreas = impactText.split(',').map(s => s.trim()).filter(Boolean)
    const audioUrl    = clearAudio ? null : (initial?.audio_url ?? null)

    try {
      await onSave({
        name:          name.trim(),
        description:   description.trim(),
        exercise_type: exType,
        impact_areas:  impactAreas,
        default_sets:  Math.min(20, Math.max(1, parseInt(sets, 10) || 3)),
        default_reps:  reps.trim() || '10',
        audio_url:     audioUrl,
        sort_order:    initial?.sort_order ?? 99,
      }, audioBlob)
    } catch (e: unknown) {
      setErr(toErrorMessage(e, 'Could not save the exercise. Please try again.'))
    }
  }

  const selBtn = (active: boolean, color: string): React.CSSProperties => ({
    padding: '8px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s, border-color 0.15s',
    minHeight: 44,
    border: `1.5px solid ${active ? color : 'var(--border)'}`,
    background: active ? `color-mix(in srgb, ${color} 16%, transparent)` : 'var(--bg-input)',
    color: active ? color : 'var(--text-muted)',
  })

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
      {/* Exercise type */}
      <div>
        <div id={`${idPrefix}-type-label`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>
          Exercise Type
        </div>
        <div role="group" aria-labelledby={`${idPrefix}-type-label`} style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {EXERCISE_TYPES.map(et => {
            const info = EXERCISE_TYPE_LABELS[et]
            return (
              <button key={et} type="button" aria-pressed={exType === et} onClick={() => setExType(et)} style={selBtn(exType === et, info.color)}>
                <span aria-hidden="true" className="emoji">{info.icon}</span> {info.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Name */}
      <div>
        <label htmlFor={`${idPrefix}-name`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>Exercise Name *</label>
        <input id={`${idPrefix}-name`} type="text" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Barbell Back Squat" autoComplete="off" style={inputStyle} />
      </div>

      {/* Description */}
      <div>
        <label htmlFor={`${idPrefix}-desc`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>Description / Coaching Cue</label>
        <textarea id={`${idPrefix}-desc`} value={description} onChange={e => setDescription(e.target.value)} placeholder="Form tips, common mistakes, range of motion notes..." autoComplete="off" style={{ ...inputStyle, minHeight: 70, resize: 'vertical' }} />
      </div>

      {/* Sets + Reps */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor={`${idPrefix}-sets`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>Default Sets</label>
          <input id={`${idPrefix}-sets`} type="number" value={sets} onChange={e => setSets(e.target.value)} min={1} max={20} inputMode="numeric" style={inputStyle} />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-reps`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>Default Reps / Duration</label>
          <input id={`${idPrefix}-reps`} type="text" value={reps} onChange={e => setReps(e.target.value)} placeholder='e.g. "8-12" or "30 sec"' autoComplete="off" style={inputStyle} />
        </div>
      </div>

      {/* Impact areas */}
      <div>
        <label htmlFor={`${idPrefix}-areas`} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>
          Impact Areas <span style={{ textTransform: 'none', fontWeight: 400 }}>(comma-separated)</span>
        </label>
        <input id={`${idPrefix}-areas`} type="text" value={impactText} onChange={e => setImpactText(e.target.value)} placeholder="e.g. quads, glutes, hamstrings" autoComplete="off" style={inputStyle} />
      </div>

      {/* Audio recorder */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
        <AudioRecorder
          existingUrl={clearAudio ? null : initial?.audio_url}
          onRecorded={blob => { setAudioBlob(blob); setClearAudio(false) }}
          onClear={() => { setAudioBlob(null); setClearAudio(true) }}
        />
      </div>

      {err && <div role="alert" style={{ fontSize: 12, color: 'var(--red)' }}>⚠ {err}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={saving} style={{ flex: 1, minHeight: 44, padding: '10px 0', borderRadius: 12, fontSize: 13, fontWeight: 700, border: 'none', cursor: saving ? 'not-allowed' : 'pointer', background: saving ? 'color-mix(in srgb, var(--green) 20%, transparent)' : 'var(--green)', color: saving ? 'var(--text-muted)' : 'var(--on-accent)' }}>
          {saving ? 'Saving…' : initial ? 'Update Exercise' : 'Add to Library'}
        </button>
        <button type="button" onClick={onCancel} style={{ minHeight: 44, padding: '10px 14px', borderRadius: 12, fontSize: 13, fontWeight: 600, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}>
          Cancel
        </button>
      </div>
    </form>
  )
}
