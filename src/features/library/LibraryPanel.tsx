import { memo, useCallback, useId, useMemo, useState } from 'react'
import ExerciseForm from './ExerciseForm'
import Card from '../../components/Card'
import VirtualList from '../../components/VirtualList'
import AreaHeader from '../workout/AreaHeader'
import { groupByArea } from '../workout/groupByArea'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS, exerciseTypeInfo,
  type ExerciseLibraryItem, type NewExerciseLibraryItem, type ExerciseType,
} from '../../types'

interface LibraryPanelProps {
  exercises:     ExerciseLibraryItem[]
  saving:        boolean
  currentUserId: string | null
  onOpen:        (exercise: ExerciseLibraryItem) => void
  onAdd:         (item: NewExerciseLibraryItem, blob: Blob | null) => Promise<void>
  onUpdate:      (id: number, item: Partial<NewExerciseLibraryItem>, blob: Blob | null, previousAudioUrl: string | null) => Promise<void>
  onRemove:      (id: number, audioUrl?: string | null) => Promise<void>
}

type LibRow =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'exercise'; key: string; ex: ExerciseLibraryItem }

const HEADER_HEIGHT = 42
const EXERCISE_HEIGHT = 72
const libRowHeight = (row: LibRow) => (row.kind === 'header' ? HEADER_HEIGHT : EXERCISE_HEIGHT)

interface ExerciseRowProps {
  ex:        ExerciseLibraryItem
  canManage: boolean
  onOpen:    (ex: ExerciseLibraryItem) => void
  onEdit:    (ex: ExerciseLibraryItem) => void
  onDelete:  (ex: ExerciseLibraryItem) => void
}

const ExerciseRow = memo(function ExerciseRow({
  ex, canManage, onOpen, onEdit, onDelete,
}: ExerciseRowProps) {
  const info = exerciseTypeInfo(ex.exercise_type)
  return (
    <div className="lib-row-wrap">
      <div className="lib-row-card">
        <button
          type="button"
          onClick={() => onOpen(ex)}
          aria-label={`Open ${ex.name}`}
          className="lib-row-main"
        >
          <span aria-hidden="true" className="lib-row-icon">{info.icon}</span>
          <span className="lib-row-text">
            <span className="lib-row-name">{ex.name}</span>
            <span className="lib-row-meta">
              <span className="lib-row-type" style={{ color: info.color }}>{info.label}</span>
              <span className="lib-row-sets">{ex.default_sets} sets · {ex.default_reps}</span>
              {ex.audio_url && <span className="lib-row-audio"><span aria-hidden="true" className="emoji">🎙</span> audio</span>}
            </span>
          </span>
        </button>
        <div className="lib-row-actions">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => onEdit(ex)}
                aria-label={`Edit ${ex.name}`}
                className="lib-icon-btn lib-edit-btn"
              >✏</button>
              <button
                type="button"
                onClick={() => onDelete(ex)}
                aria-label={`Delete ${ex.name}`}
                className="lib-icon-btn lib-delete-btn"
              >🗑</button>
            </>
          )}
          <span aria-hidden="true" className="lib-row-chevron">›</span>
        </div>
      </div>
    </div>
  )
})

function LibraryPanel({
  exercises, saving, currentUserId, onOpen, onAdd, onUpdate, onRemove,
}: LibraryPanelProps) {
  const [showForm,   setShowForm]   = useState(false)
  const [editItem,   setEditItem]   = useState<ExerciseLibraryItem | null>(null)
  const [filterType, setFilterType] = useState<ExerciseType | 'all'>('all')
  const [searchQ,    setSearchQ]    = useState('')
  const [actionErr,  setActionErr]  = useState('')
  const searchId = useId()

  // Precompute one lower-cased search string per exercise so each keystroke
  // only does a single includes() per row (no per-row allocation or Map lookup).
  const searchText = useMemo(
    () => exercises.map(ex => `${ex.name}\n${ex.impact_areas.join('\n')}`.toLowerCase()),
    [exercises],
  )

  const visible = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    if (filterType === 'all' && !q) return exercises
    return exercises.filter((ex, i) => {
      if (filterType !== 'all' && ex.exercise_type !== filterType) return false
      return !q || searchText[i].includes(q)
    })
  }, [exercises, filterType, searchQ, searchText])

  const rows = useMemo<LibRow[]>(() => {
    const out: LibRow[] = []
    for (const group of groupByArea(visible, ex => ex)) {
      out.push({ kind: 'header', key: `h:${group.key || 'untagged'}`, label: group.label, count: group.items.length })
      for (const ex of group.items) out.push({ kind: 'exercise', key: `e:${ex.id}`, ex })
    }
    return out
  }, [visible])

  const handleEdit = useCallback((ex: ExerciseLibraryItem) => {
    setEditItem(ex); setShowForm(false); setActionErr('')
  }, [])

  const handleDelete = useCallback(async (ex: ExerciseLibraryItem) => {
    if (!window.confirm(`Delete "${ex.name}"? This removes it from all workout plans.`)) return
    setActionErr('')
    try { await onRemove(ex.id, ex.audio_url) }
    catch (e: unknown) { setActionErr(e instanceof Error ? e.message : 'Could not delete exercise') }
  }, [onRemove])

  const renderRow = useCallback((row: LibRow) => {
    if (row.kind === 'header') {
      return (
        <div className="lib-group-header">
          <AreaHeader label={row.label} count={row.count} style={{ margin: 0, width: '100%' }} />
        </div>
      )
    }
    return (
      <ExerciseRow
        ex={row.ex}
        canManage={!!currentUserId && row.ex.created_by === currentUserId}
        onOpen={onOpen}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    )
  }, [currentUserId, onOpen, handleEdit, handleDelete])

  return (
    <div className="lib-panel">
      {/* Search */}
      <label htmlFor={searchId} className="sr-only">Search exercises</label>
      <input
        id={searchId}
        type="search"
        value={searchQ}
        onChange={e => setSearchQ(e.target.value)}
        placeholder="Search exercises or muscle groups…"
        autoComplete="off"
        className="lib-search"
      />

      {/* Type filter + Add */}
      <div role="group" aria-label="Filter by exercise type" className="lib-filter-bar">
        <button
          type="button"
          aria-pressed={filterType === 'all'}
          onClick={() => setFilterType('all')}
          className="lib-filter-btn lib-filter-all"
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
              className="lib-filter-btn lib-filter-type"
              style={{ '--type-color': info.color } as React.CSSProperties}
            >
              <span aria-hidden="true" className="emoji">{info.icon}</span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => { setShowForm(true); setEditItem(null); setActionErr('') }}
          className="lib-new-btn"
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

      <div role="status" className="lib-count">
        {visible.length} exercise{visible.length !== 1 ? 's' : ''}
      </div>

      {rows.length > 0 ? (
        <VirtualList
          items={rows}
          itemHeight={libRowHeight}
          getKey={row => row.key}
          renderItem={renderRow}
          ariaLabel="Exercise library"
        />
      ) : (
        <div className="lib-empty">
          No exercises match your search.
        </div>
      )}
    </div>
  )
}

export default memo(LibraryPanel)
