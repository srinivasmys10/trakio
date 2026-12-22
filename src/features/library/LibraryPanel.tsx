import { useId, useState } from 'react'
import ExerciseForm from './ExerciseForm'
import Card from '../../components/Card'
import AreaHeader from '../workout/AreaHeader'
import { groupByArea } from '../workout/groupByArea'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS, exerciseTypeInfo,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type ExerciseType,
} from '../../types'

const inputStyle: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-input)',
  borderRadius: 16, color: 'var(--text-primary)', fontSize: 16,
  padding: '11px 14px', fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
}

interface LibraryPanelProps {
  exercises:     ExerciseLibraryItem[]
  saving:        boolean
  currentUserId: string | null
  onOpen:        (exercise: ExerciseLibraryItem) => void
  onAdd:         (item: NewExerciseLibraryItem, blob: Blob | null) => Promise<void>
  onUpdate:      (id: number, item: Partial<NewExerciseLibraryItem>, blob: Blob | null, previousAudioUrl: string | null) => Promise<void>
  onRemove:      (id: number, audioUrl?: string | null) => Promise<void>
}

export default function LibraryPanel({
  exercises, saving, currentUserId, onOpen, onAdd, onUpdate, onRemove,
}: LibraryPanelProps) {
  const [showForm,   setShowForm]   = useState(false)
  const [editItem,   setEditItem]   = useState<ExerciseLibraryItem | null>(null)
  const [filterType, setFilterType] = useState<ExerciseType | 'all'>('all')
  const [searchQ,    setSearchQ]    = useState('')
  const [actionErr,  setActionErr]  = useState('')
  const searchId = useId()

  const visible = exercises.filter(ex => {
    const q = searchQ.trim().toLowerCase()
    const typeOk   = filterType === 'all' || ex.exercise_type === filterType
    const searchOk = !q || ex.name.toLowerCase().includes(q) || ex.impact_areas.some(a => a.toLowerCase().includes(q))
    return typeOk && searchOk
  })

  const renderEx = (ex: ExerciseLibraryItem) => {
    const info = exerciseTypeInfo(ex.exercise_type)
    const canManage = !!currentUserId && ex.created_by === currentUserId
    return (
      <div
        key={ex.id}
        style={{ background: 'var(--surface)', borderRadius: 22, marginBottom: 8, overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px 4px 0' }}
      >
        <button
          type="button"
          onClick={() => onOpen(ex)}
          aria-label={`Open ${ex.name}`}
          style={{
            flex: 1, minWidth: 0, minHeight: 56, padding: '10px 12px', display: 'flex', alignItems: 'center',
            gap: 10, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', color: 'inherit',
            fontFamily: 'inherit',
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 16, flexShrink: 0 }}>{info.icon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ex.name}</span>
            <span style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: info.color, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{info.label}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{ex.default_sets} sets · {ex.default_reps}</span>
              {ex.audio_url && <span style={{ fontSize: 10, color: 'var(--amber)' }}><span aria-hidden="true">🎙</span> audio</span>}
            </span>
          </span>
        </button>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0, alignItems: 'center' }}>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => { setEditItem(ex); setShowForm(false); setActionErr('') }}
                aria-label={`Edit ${ex.name}`}
                style={{ width: 44, height: 44, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 999, color: 'var(--blue)', fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >✏</button>
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`Delete "${ex.name}"? This removes it from all workout plans.`)) return
                  setActionErr('')
                  try { await onRemove(ex.id, ex.audio_url) }
                  catch (e: unknown) { setActionErr(e instanceof Error ? e.message : 'Could not delete exercise') }
                }}
                aria-label={`Delete ${ex.name}`}
                style={{ width: 44, height: 44, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', borderRadius: 999, color: 'var(--red)', fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >🗑</button>
            </>
          )}
          <span aria-hidden="true" style={{ color: 'var(--text-muted)', fontSize: 14, width: 16, textAlign: 'center' }}>›</span>
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      {/* Search */}
      <label htmlFor={searchId} className="sr-only">Search exercises</label>
      <input
        id={searchId}
        type="search"
        value={searchQ}
        onChange={e => setSearchQ(e.target.value)}
        placeholder="Search exercises or muscle groups…"
        autoComplete="off"
        style={{ ...inputStyle, marginBottom: 10 }}
      />

      {/* Type filter + Add */}
      <div role="group" aria-label="Filter by exercise type" style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
        <button
          type="button"
          aria-pressed={filterType === 'all'}
          onClick={() => setFilterType('all')}
          style={{ minHeight: 44, padding: '6px 12px', borderRadius: 999, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', border: `1.5px solid ${filterType === 'all' ? 'var(--text-secondary)' : 'var(--border)'}`, background: filterType === 'all' ? 'color-mix(in srgb, var(--text-secondary) 12%, transparent)' : 'var(--surface)', color: filterType === 'all' ? 'var(--text-secondary)' : 'var(--text-muted)' }}
        >All</button>
        {EXERCISE_TYPES.map(et => {
          const info   = EXERCISE_TYPE_LABELS[et]
          const active = filterType === et
          return (
            <button
              key={et}
              type="button"
              aria-pressed={active}
              aria-label={`Filter by ${info.label}`}
              title={info.label}
              onClick={() => setFilterType(et)}
              style={{ minWidth: 44, minHeight: 44, padding: '6px 12px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', border: `1.5px solid ${active ? info.color : 'var(--border)'}`, background: active ? `color-mix(in srgb, ${info.color} 14%, transparent)` : 'var(--surface)', color: active ? info.color : 'var(--text-muted)' }}
            >
              <span aria-hidden="true">{info.icon}</span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => { setShowForm(true); setEditItem(null); setActionErr('') }}
          style={{ marginLeft: 'auto', minHeight: 44, padding: '8px 16px', borderRadius: 999, fontSize: 12, fontWeight: 700, border: 'none', background: 'var(--green)', color: 'var(--on-accent)', cursor: 'pointer', fontFamily: 'inherit' }}
        >+ New Exercise</button>
      </div>

      {actionErr && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--red)', marginBottom: 10 }}>⚠ {actionErr}</div>
      )}

      {/* Add/Edit form */}
      {(showForm || editItem) && (
        <Card style={{ marginBottom: 14, borderColor: editItem ? 'color-mix(in srgb, var(--blue) 35%, transparent)' : 'color-mix(in srgb, var(--green) 35%, transparent)' }}>
          <h2 style={{ fontSize: 13, fontWeight: 700, color: editItem ? 'var(--blue)' : 'var(--green)', marginBottom: 12, marginTop: 0 }}>
            {editItem ? `✏ Edit: ${editItem.name}` : '➕ New Exercise'}
          </h2>
          <ExerciseForm
            initial={editItem ?? undefined}
            saving={saving}
            onSave={async (item, blob) => {
              if (editItem) await onUpdate(editItem.id, item, blob, editItem.audio_url)
              else await onAdd(item, blob)
              setShowForm(false); setEditItem(null)
            }}
            onCancel={() => { setShowForm(false); setEditItem(null) }}
          />
        </Card>
      )}

      <div role="status" style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
        {visible.length} exercise{visible.length !== 1 ? 's' : ''}
      </div>

      {groupByArea(visible, ex => ex).map(g => (
        <div key={g.key || 'untagged'} style={{ marginBottom: 8 }}>
          <AreaHeader label={g.label} count={g.items.length} />
          {g.items.map(renderEx)}
        </div>
      ))}
      {visible.length === 0 && (
        <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: 13 }}>
          No exercises match your search.
        </div>
      )}
    </div>
  )
}
