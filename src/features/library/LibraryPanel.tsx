import { memo, useCallback, useId, useMemo, useState } from 'react'
import ExerciseForm from './ExerciseForm'
import Card from '../../components/Card'
import Icon from '../../components/Icon'
import { exerciseTypeIcon } from '../../components/iconMap'
import VirtualList from '../../components/VirtualList'
import AreaHeader from '../workout/AreaHeader'
import { groupByArea } from '../workout/groupByArea'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS, exerciseTypeInfo,
  type ExerciseDifficulty, type ExerciseLibraryItem, type NewExerciseLibraryItem, type ExerciseType,
} from '../../types'
import {
  DIFFICULTY_LABELS, DIFFICULTY_OPTIONS, EQUIPMENT_OPTIONS,
  exerciseAliases, exerciseEquipment, exerciseMuscles, matchesExerciseMetadataFilter,
} from '../../lib/exerciseMetadata'
import { CANONICAL_MUSCLES, muscleName } from '../../lib/muscles'
import { useGymPlaces } from '../../hooks/useGymPlaces'
import { filterExercisesByPlace } from '../../lib/gymPlaceFilters'

interface LibraryPanelProps {
  exercises:     ExerciseLibraryItem[]
  saving:        boolean
  currentUserId: string | null
  onOpen:        (exercise: ExerciseLibraryItem) => void
  onAdd:         (item: NewExerciseLibraryItem) => Promise<void>
  onUpdate:      (id: number, item: Partial<NewExerciseLibraryItem>) => Promise<void>
  onRemove:      (id: number) => Promise<void>
  /** Hides an exercise someone else created from your library. */
  onHide:        (id: number) => Promise<void>
  /** Exercises you have hidden, and how to show one again. */
  hiddenItems:   ExerciseLibraryItem[]
  onUnhide:      (id: number) => Promise<void>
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
  onHide:    (ex: ExerciseLibraryItem) => void
}

const ExerciseRow = memo(function ExerciseRow({
  ex, canManage, onOpen, onEdit, onDelete, onHide,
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
          <span aria-hidden="true" className="lib-row-icon"><Icon name={exerciseTypeIcon(ex.exercise_type)} size={19} /></span>
          <span className="lib-row-text">
            <span className="lib-row-name">{ex.name}</span>
            <span className="lib-row-meta">
              <span className="lib-row-type" style={{ color: info.color }}>{info.label}</span>
              <span className="lib-row-sets">{ex.default_sets} sets · {ex.default_reps}</span>
              {ex.is_starter && (
                <span className="lib-row-type" style={{ color: 'var(--green)' }}>Starter</span>
              )}
              {ex.is_draft && (
                <span className="lib-row-type" style={{ color: 'var(--amber)' }}>Draft · not published</span>
              )}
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
              ><Icon name="edit" size={17} /></button>
              <button
                type="button"
                onClick={() => onDelete(ex)}
                aria-label={`Delete ${ex.name}`}
                className="lib-icon-btn lib-delete-btn"
              ><Icon name="trash" size={17} /></button>
            </>
          )}
          {!canManage && (
            <button
              type="button"
              onClick={() => onHide(ex)}
              aria-label={`Hide ${ex.name} from my library`}
              title="Hide from my library"
              className="lib-icon-btn lib-hide-btn"
            ><Icon name="eye-off" size={17} /></button>
          )}
          <span aria-hidden="true" className="lib-row-chevron"><Icon name="chevron-right" size={16} /></span>
        </div>
      </div>
    </div>
  )
})

function LibraryPanel({
  exercises, saving, currentUserId, onOpen, onAdd, onUpdate, onRemove, onHide, hiddenItems, onUnhide,
}: LibraryPanelProps) {
  const [showHidden, setShowHidden] = useState(false)
  const [showForm,   setShowForm]   = useState(false)
  const [editItem,   setEditItem]   = useState<ExerciseLibraryItem | null>(null)
  const [filterType, setFilterType] = useState<ExerciseType | 'all'>('all')
  const [filterMuscle, setFilterMuscle] = useState('')
  const [filterEquipment, setFilterEquipment] = useState('')
  const [filterDifficulty, setFilterDifficulty] = useState<ExerciseDifficulty | ''>('')
  const [strictPlace, setStrictPlace] = useState(false)
  const { places, selectedId: placeId, selectedPlace, setSelectedId: setPlaceId } = useGymPlaces()
  const [searchQ,    setSearchQ]    = useState('')
  const [actionErr,  setActionErr]  = useState('')
  const scopedExercises = useMemo(
    () => filterExercisesByPlace(exercises, selectedPlace, { strict: strictPlace }),
    [exercises, selectedPlace, strictPlace],
  )

  const searchId = useId()
  const muscleId = useId()
  const equipmentId = useId()
  const difficultyId = useId()

  // Precompute one lower-cased search string per exercise so each keystroke
  // only does a single includes() per row (no per-row allocation or Map lookup).
  const searchText = useMemo(
    () => scopedExercises.map(ex => [
      ex.name,
      ...(ex.impact_areas ?? []),
      ...exerciseMuscles(ex),
      ...exerciseEquipment(ex),
      ...exerciseAliases(ex),
      ex.difficulty ?? '',
    ].join('\n').toLowerCase()),
    [scopedExercises],
  )

  const visible = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    const metadataFilter = {
      muscle: filterMuscle || null,
      secondary: true,
      equipment: filterEquipment || null,
      difficulty: filterDifficulty || null,
    }
    const hasMetadataFilter = !!(filterMuscle || filterEquipment || filterDifficulty || selectedPlace)
    if (filterType === 'all' && !q && !hasMetadataFilter) return scopedExercises
    return scopedExercises.filter((ex, i) => {
      if (filterType !== 'all' && ex.exercise_type !== filterType) return false
      if (q && !searchText[i].includes(q)) return false
      return matchesExerciseMetadataFilter(ex, metadataFilter)
    })
  }, [scopedExercises, selectedPlace, filterType, filterMuscle, filterEquipment, filterDifficulty, searchQ, searchText])

  const rows = useMemo<LibRow[]>(() => {
    const out: LibRow[] = []
    for (const group of groupByArea(visible, ex => ex)) {
      out.push({ kind: 'header', key: `h:${group.key || 'untagged'}`, label: group.label, count: group.items.length })
      for (const ex of group.items) out.push({ kind: 'exercise', key: `e:${ex.id}`, ex })
    }
    return out
  }, [visible])

  const draftCount = useMemo(() => exercises.filter(ex => ex.is_draft).length, [exercises])

  const handleEdit = useCallback((ex: ExerciseLibraryItem) => {
    setEditItem(ex); setShowForm(false); setActionErr('')
  }, [])

  const handleDelete = useCallback(async (ex: ExerciseLibraryItem) => {
    setActionErr('')
    try { await onRemove(ex.id) }
    catch (e: unknown) { setActionErr(e instanceof Error ? e.message : 'Could not delete exercise') }
  }, [onRemove])

  const handleHide = useCallback(async (ex: ExerciseLibraryItem) => {
    setActionErr('')
    try { await onHide(ex.id) }
    catch (e: unknown) { setActionErr(e instanceof Error ? e.message : 'Could not hide exercise') }
  }, [onHide])

  const handleUnhide = async (ex: ExerciseLibraryItem) => {
    setActionErr('')
    try { await onUnhide(ex.id) }
    catch (e: unknown) { setActionErr(e instanceof Error ? e.message : 'Could not show exercise') }
  }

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
        canManage={!!currentUserId && row.ex.created_by === currentUserId && row.ex.is_starter !== true}
        onOpen={onOpen}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onHide={handleHide}
      />
    )
  }, [currentUserId, onOpen, handleEdit, handleDelete, handleHide])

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
              <Icon name={exerciseTypeIcon(et)} size={17} />
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => { setShowForm(true); setEditItem(null); setActionErr('') }}
          className="lib-new-btn"
        ><Icon name="plus" size={16} /> New exercise</button>
      </div>

      {/* Structured metadata filters */}
      <div className="lib-meta-filters" role="group" aria-label="Filter by exercise details">
        <label htmlFor={muscleId} className="sr-only">Filter by muscle</label>
        <select id={muscleId} value={filterMuscle} onChange={e => setFilterMuscle(e.target.value)} className="lib-select">
          <option value="">All muscles</option>
          {CANONICAL_MUSCLES.map(muscle => (
            <option key={muscle} value={muscle}>{muscleName(muscle)}</option>
          ))}
        </select>
        <label htmlFor={equipmentId} className="sr-only">Filter by equipment</label>
        <select id={equipmentId} value={filterEquipment} onChange={e => setFilterEquipment(e.target.value)} className="lib-select">
          <option value="">All equipment</option>
          {EQUIPMENT_OPTIONS.map(item => (
            <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>
          ))}
        </select>
        <label htmlFor={difficultyId} className="sr-only">Filter by difficulty</label>
        <select
          id={difficultyId}
          value={filterDifficulty}
          onChange={e => setFilterDifficulty(
            DIFFICULTY_OPTIONS.includes(e.target.value as ExerciseDifficulty) ? e.target.value as ExerciseDifficulty : '',
          )}
          className="lib-select"
        >
          <option value="">All levels</option>
          {DIFFICULTY_OPTIONS.map(level => (
            <option key={level} value={level}>{DIFFICULTY_LABELS[level]}</option>
          ))}
        </select>
        {places.length > 0 && (
          <label htmlFor={`${searchId}-place`} className="lib-place-filter">
            <span className="sr-only">Filter by gym place</span>
            <select
              id={`${searchId}-place`}
              value={placeId}
              onChange={e => setPlaceId(e.target.value)}
              className="lib-select"
            >
              <option value="">All gym places</option>
              {places.map(place => <option key={place.id} value={place.id}>{place.name}</option>)}
            </select>
            {selectedPlace && (
              <span className="lib-place-strict">
                <input
                  type="checkbox"
                  checked={strictPlace}
                  onChange={e => setStrictPlace(e.target.checked)}
                />
                Only matching equipment
              </span>
            )}
          </label>
        )}
      </div>

      {draftCount > 0 && (
        <div role="status" className="lib-draft-note" style={{
          fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)',
          border: '1px solid color-mix(in srgb, var(--amber) 40%, var(--border))',
          background: 'color-mix(in srgb, var(--amber) 8%, transparent)',
          borderRadius: 12, padding: '9px 12px', marginBottom: 10,
        }}>
          <b>{draftCount} local draft{draftCount === 1 ? '' : 's'}</b> saved only on this device. Open a draft to publish it to the shared library or discard it.
        </div>
      )}

      {actionErr && (
        <div role="alert" className="lib-alert"><Icon name="alert" size={15} /> {actionErr}</div>
      )}

      {hiddenItems.length > 0 && (
        <div className="lib-hidden">
          <button
            type="button"
            aria-expanded={showHidden}
            onClick={() => setShowHidden(v => !v)}
            className="lib-hidden-toggle"
          >
            {hiddenItems.length} hidden from your library · {showHidden ? 'Hide list' : 'Show'}
          </button>
          {showHidden && (
            <ul className="lib-hidden-list" aria-label="Hidden exercises">
              {hiddenItems.map(ex => (
                <li key={ex.id}>
                  <span>{ex.name}</span>
                  <button type="button" onClick={() => void handleUnhide(ex)} className="lib-unhide-btn">Show again</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Add/Edit form */}
      {(showForm || editItem) && (
        <Card style={{ marginBottom: 14, borderColor: editItem ? 'color-mix(in srgb, var(--blue) 35%, transparent)' : 'color-mix(in srgb, var(--green) 35%, transparent)' }}>
          <h2 style={{ fontSize: 13, fontWeight: 700, color: editItem ? 'var(--blue)' : 'var(--green)', marginBottom: 12, marginTop: 0 }}>
            {editItem ? <><Icon name="edit" size={16} /> Edit: {editItem.name}</> : <><Icon name="plus" size={16} /> New exercise</>}
          </h2>
          <ExerciseForm
            initial={editItem ?? undefined}
            saving={saving}
            onSave={async (item) => {
              if (editItem) await onUpdate(editItem.id, item)
              else await onAdd(item)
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
