import { useId, useState, type FormEvent } from 'react'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS,
  isExerciseDifficulty,
  type ExerciseDifficulty, type ExerciseLibraryItem, type NewExerciseLibraryItem, type ExerciseType,
} from '../../types'
import {
  DIFFICULTY_LABELS, DIFFICULTY_OPTIONS, EQUIPMENT_OPTIONS,
  parseInstructionText, parseMetadataList, sanitizeAliasList, sanitizeEquipmentList,
  sanitizeInstructionList, sanitizeMuscleList, validateExerciseMetadata,
} from '../../lib/exerciseMetadata'
import { CANONICAL_MUSCLES, muscleName } from '../../lib/muscles'
import { toErrorMessage } from '../../lib/errors'
import Icon from '../../components/Icon'
import { exerciseTypeIcon } from '../../components/iconMap'

const inputStyle: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-input)',
  borderRadius: 16, color: 'var(--text-primary)', fontSize: 16,
  padding: '11px 14px', fontFamily: 'inherit',
  width: '100%', boxSizing: 'border-box',
}

const labelStyle: React.CSSProperties = {
  fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)',
  marginBottom: 6, display: 'block',
}

interface ExerciseFormProps {
  initial?:  ExerciseLibraryItem
  saving:    boolean
  onSave:    (item: NewExerciseLibraryItem) => Promise<void>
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
  const [slug,         setSlug]         = useState(initial?.slug ?? '')
  const [primaryText,  setPrimaryText]  = useState(
    (initial?.primary_muscles?.length ? initial.primary_muscles : initial?.impact_areas ?? []).join(', '),
  )
  const [secondaryText, setSecondaryText] = useState((initial?.secondary_muscles ?? []).join(', '))
  const [equipment,    setEquipment]    = useState<string[]>(initial?.equipment ?? [])
  const [difficulty,   setDifficulty]   = useState<ExerciseDifficulty | ''>(
    isExerciseDifficulty(initial?.difficulty) ? initial.difficulty : '',
  )
  const [instructionsText, setInstructionsText] = useState((initial?.instructions ?? []).join('\n'))
  const [aliasesText,  setAliasesText]  = useState((initial?.aliases ?? []).join(', '))
  const [err,          setErr]          = useState('')

  const toggleEquipment = (value: string) => {
    setEquipment(current => current.includes(value)
      ? current.filter(item => item !== value)
      : [...current, value])
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setErr('Name is required'); return }

    const impactAreas = impactText.split(',').map(s => s.trim()).filter(Boolean)
    const metadata = {
      slug: slug.trim() ? slug.trim().toLowerCase() : null,
      primary_muscles: parseMetadataList(primaryText, 8),
      secondary_muscles: parseMetadataList(secondaryText, 10),
      equipment: sanitizeEquipmentList(equipment),
      difficulty: difficulty || null,
      instructions: parseInstructionText(instructionsText),
      aliases: parseMetadataList(aliasesText, 20),
    }
    const validationError = validateExerciseMetadata(metadata)
    if (validationError) { setErr(validationError); return }
    setErr('')

    try {
      await onSave({
        name:          name.trim(),
        description:   description.trim(),
        exercise_type: exType,
        impact_areas:  impactAreas,
        default_sets:  Math.min(20, Math.max(1, parseInt(sets, 10) || 3)),
        default_reps:  reps.trim() || '10',
        sort_order:    initial?.sort_order ?? 99,
        slug:          metadata.slug,
        primary_muscles: sanitizeMuscleList(metadata.primary_muscles),
        secondary_muscles: sanitizeMuscleList(metadata.secondary_muscles, true),
        equipment:     sanitizeEquipmentList(metadata.equipment),
        difficulty:    metadata.difficulty,
        instructions:  sanitizeInstructionList(metadata.instructions),
        aliases:       sanitizeAliasList(metadata.aliases),
      })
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
        <div id={`${idPrefix}-type-label`} style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
          Exercise Type
        </div>
        <div role="group" aria-labelledby={`${idPrefix}-type-label`} style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {EXERCISE_TYPES.map(et => {
            const info = EXERCISE_TYPE_LABELS[et]
            return (
              <button key={et} type="button" aria-pressed={exType === et} onClick={() => setExType(et)} style={selBtn(exType === et, info.color)}>
                <Icon name={exerciseTypeIcon(et)} size={16} /> {info.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Name */}
      <div>
        <label htmlFor={`${idPrefix}-name`} style={labelStyle}>Exercise Name *</label>
        <input id={`${idPrefix}-name`} type="text" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Barbell Back Squat" autoComplete="off" style={inputStyle} />
      </div>

      {/* Description */}
      <div>
        <label htmlFor={`${idPrefix}-desc`} style={labelStyle}>Description / Coaching Cue</label>
        <textarea id={`${idPrefix}-desc`} value={description} onChange={e => setDescription(e.target.value)} placeholder="Form tips, common mistakes, range of motion notes..." autoComplete="off" style={{ ...inputStyle, minHeight: 70, resize: 'vertical' }} />
      </div>

      {/* Sets + Reps */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor={`${idPrefix}-sets`} style={labelStyle}>Default Sets</label>
          <input id={`${idPrefix}-sets`} type="number" value={sets} onChange={e => setSets(e.target.value)} min={1} max={20} inputMode="numeric" style={inputStyle} />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-reps`} style={labelStyle}>Default Reps / Duration</label>
          <input id={`${idPrefix}-reps`} type="text" value={reps} onChange={e => setReps(e.target.value)} placeholder='e.g. "8-12" or "30 sec"' autoComplete="off" style={inputStyle} />
        </div>
      </div>

      {/* Impact areas */}
      <div>
        <label htmlFor={`${idPrefix}-areas`} style={labelStyle}>
          Impact Areas <span style={{ textTransform: 'none', fontWeight: 400 }}>(comma-separated)</span>
        </label>
        <input id={`${idPrefix}-areas`} type="text" value={impactText} onChange={e => setImpactText(e.target.value)} placeholder="e.g. quads, glutes, hamstrings" autoComplete="off" style={inputStyle} />
      </div>

      {/* Structured metadata */}
      <fieldset style={{ border: '1px solid var(--border)', borderRadius: 16, padding: 12, margin: 0 }}>
        <legend style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', padding: '0 6px' }}>
          Exercise details
        </legend>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label htmlFor={`${idPrefix}-primary`} style={labelStyle}>Primary muscles</label>
            <input id={`${idPrefix}-primary`} type="text" value={primaryText} onChange={e => setPrimaryText(e.target.value)} placeholder="e.g. quads, glutes" autoComplete="off" list={`${idPrefix}-muscles`} style={inputStyle} />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-secondary`} style={labelStyle}>Secondary muscles</label>
            <input id={`${idPrefix}-secondary`} type="text" value={secondaryText} onChange={e => setSecondaryText(e.target.value)} placeholder="e.g. hamstrings" autoComplete="off" list={`${idPrefix}-muscles`} style={inputStyle} />
          </div>
        </div>
        <datalist id={`${idPrefix}-muscles`}>
          {CANONICAL_MUSCLES.map(muscle => <option key={muscle} value={muscle}>{muscleName(muscle)}</option>)}
        </datalist>

        <div style={{ marginTop: 12 }}>
          <div id={`${idPrefix}-equipment-label`} style={labelStyle}>Equipment</div>
          <div role="group" aria-labelledby={`${idPrefix}-equipment-label`} style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {EQUIPMENT_OPTIONS.map(item => {
              const active = equipment.includes(item)
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleEquipment(item)}
                  style={selBtn(active, 'var(--green)')}
                >{item}</button>
              )
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          <div>
            <label htmlFor={`${idPrefix}-difficulty`} style={labelStyle}>Difficulty</label>
            <select
              id={`${idPrefix}-difficulty`}
              value={difficulty}
              onChange={e => setDifficulty(isExerciseDifficulty(e.target.value) ? e.target.value : '')}
              style={inputStyle}
            >
              <option value="">Not set</option>
              {DIFFICULTY_OPTIONS.map(level => (
                <option key={level} value={level}>{DIFFICULTY_LABELS[level]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-slug`} style={labelStyle}>Slug <span style={{ fontWeight: 400 }}>(optional)</span></label>
            <input id={`${idPrefix}-slug`} type="text" value={slug} onChange={e => setSlug(e.target.value)} placeholder="e.g. back-squat" autoComplete="off" spellCheck={false} style={inputStyle} />
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <label htmlFor={`${idPrefix}-aliases`} style={labelStyle}>
            Aliases <span style={{ textTransform: 'none', fontWeight: 400 }}>(comma-separated, used by scan)</span>
          </label>
          <input id={`${idPrefix}-aliases`} type="text" value={aliasesText} onChange={e => setAliasesText(e.target.value)} placeholder="e.g. back squat, barbell squat" autoComplete="off" style={inputStyle} />
        </div>

        <div style={{ marginTop: 12 }}>
          <label htmlFor={`${idPrefix}-instructions`} style={labelStyle}>
            Instructions <span style={{ textTransform: 'none', fontWeight: 400 }}>(one step per line)</span>
          </label>
          <textarea id={`${idPrefix}-instructions`} value={instructionsText} onChange={e => setInstructionsText(e.target.value)} placeholder={'Set up under the bar\nBrace your core\nSquat to depth and drive up'} autoComplete="off" style={{ ...inputStyle, minHeight: 90, resize: 'vertical' }} />
        </div>
      </fieldset>

      {err && <div role="alert" className="exercise-alert"><Icon name="alert" size={15} /> {err}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={saving} style={{ flex: 1, minHeight: 44, padding: '10px 0', borderRadius: 14, fontSize: 13, fontWeight: 700, border: 'none', cursor: saving ? 'not-allowed' : 'pointer', background: saving ? 'color-mix(in srgb, var(--green) 20%, transparent)' : 'var(--green)', color: saving ? 'var(--text-muted)' : 'var(--on-accent)' }}>
          {saving ? 'Saving…' : initial ? 'Update Exercise' : 'Add to Library'}
        </button>
        <button type="button" onClick={onCancel} style={{ minHeight: 44, padding: '10px 14px', borderRadius: 14, fontSize: 13, fontWeight: 600, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}>
          Cancel
        </button>
      </div>
    </form>
  )
}
