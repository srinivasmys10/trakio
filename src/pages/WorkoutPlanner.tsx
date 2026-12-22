import { useState, useRef, useCallback, useEffect, type FormEvent } from 'react'
import WeekPicker,     { formatWeekRange } from '../components/WeekPicker'
import WorkoutCalendar from '../components/WorkoutCalendar'
import AudioRecorder from '../components/AudioRecorder'
import ExerciseDetail from '../components/ExerciseDetail'
import { useExerciseLibrary } from '../hooks/useExerciseLibrary'
import { useWorkoutPlan }     from '../hooks/useWorkoutPlan'
import { useLastPerformed }   from '../hooks/useLastPerformed'
import { uploadAudio }        from '../lib/exerciseLibrary'
import Card from '../components/Card'
import {
  WEEKDAYS, EXERCISE_TYPES, EXERCISE_TYPE_LABELS,
  type ExerciseLibraryItem, type NewExerciseLibraryItem,
  type ExerciseType, type Weekday,
} from '../types'

// ─── Local date helpers ───────────────────────────────────────────────────────

function localISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function addWeeks(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + n * 7))
}
function currentMondayISO(): string {
  const d   = new Date()
  const dow = d.getDay()
  return localISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (dow === 0 ? -6 : 1 - dow)))
}

const _DOW: Record<string, number> = { Monday:0,Tuesday:1,Wednesday:2,Thursday:3,Friday:4,Saturday:5,Sunday:6 }
const _MO  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function dayDate(weekStart: string, weekday: string): string {
  const [y,m,d] = weekStart.split('-').map(Number)
  const dt = new Date(y, m-1, d + (_DOW[weekday] ?? 0))
  return `${dt.getDate()} ${_MO[dt.getMonth()]}`
}

// ─── Group by impacted muscle area ────────────────────────────────────────────
// An exercise is filed under its FIRST impact area (its primary muscle), so it
// appears once. Common muscles sort in a sensible body order; others follow A–Z;
// exercises with no tags go last.

const AREA_ORDER = [
  'chest', 'shoulders', 'delts', 'back', 'lats', 'traps', 'biceps', 'triceps', 'forearms',
  'core', 'abs', 'obliques', 'lower back', 'glutes', 'quads', 'hamstrings', 'calves', 'hip flexors',
]

const areaKey   = (ex: ExerciseLibraryItem) => (ex.impact_areas[0] ?? '').trim().toLowerCase()
const areaLabel = (k: string) => k ? k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Untagged'

function groupByArea<T>(items: T[], get: (t: T) => ExerciseLibraryItem): { key: string; label: string; items: T[] }[] {
  const map = new Map<string, T[]>()
  for (const it of items) {
    const k = areaKey(get(it))
    map.set(k, [...(map.get(k) ?? []), it])
  }
  const rank = (k: string) => { const i = AREA_ORDER.indexOf(k); return i === -1 ? AREA_ORDER.length : i }
  return [...map.entries()]
    .sort(([a], [b]) => {
      if (!a) return 1
      if (!b) return -1
      return rank(a) - rank(b) || a.localeCompare(b)
    })
    .map(([key, items]) => ({ key, label: areaLabel(key), items }))
}

function AreaHeader({ label, count }: { label: string; count: number; size?: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '14px 4px 8px' }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)', flexShrink: 0 }} />
      <span className="display" style={{ fontSize: 15, color: 'var(--text-primary)' }}>{label}</span>
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--on-accent)', background: 'var(--text-secondary)', borderRadius: 999, padding: '1px 8px' }}>{count}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  )
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

const fs = (): React.CSSProperties => ({
  background: 'var(--bg-input)', border: '1px solid var(--border-input)',
  borderRadius: 16, color: 'var(--text-primary)', fontSize: 13,
  padding: '11px 14px', outline: 'none', fontFamily: 'inherit',
  width: '100%', boxSizing: 'border-box',
})

function Lbl({ children }: { children: React.ReactNode }) {
  return <label style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, display: 'block' }}>{children}</label>
}

// ─── Exercise Library Form ────────────────────────────────────────────────────

interface ExerciseFormProps {
  initial?:  ExerciseLibraryItem
  saving:    boolean
  onSave:    (item: NewExerciseLibraryItem, blob: Blob | null) => Promise<void>
  onCancel:  () => void
}

function ExerciseForm({ initial, saving, onSave, onCancel }: ExerciseFormProps) {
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

    await onSave({
      name:          name.trim(),
      description:   description.trim(),
      exercise_type: exType,
      impact_areas:  impactAreas,
      default_sets:  parseInt(sets) || 3,
      default_reps:  reps.trim() || '10',
      audio_url:     audioUrl,
      sort_order:    initial?.sort_order ?? 99,
    }, audioBlob)
  }

  const selBtn = (active: boolean, color: string): React.CSSProperties => ({
    padding: '6px 12px', borderRadius: 999, fontSize: 11, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.15s',
    border: `1.5px solid ${active ? color : 'var(--border)'}`,
    background: active ? `${color}22` : 'var(--bg-input)',
    color: active ? color : 'var(--text-muted)',
  })

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
      {/* Exercise type */}
      <div>
        <Lbl>Exercise Type</Lbl>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {EXERCISE_TYPES.map(et => {
            const info = EXERCISE_TYPE_LABELS[et]
            return (
              <button key={et} type="button" onClick={() => setExType(et)} style={selBtn(exType === et, info.color)}>
                {info.icon} {info.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Name */}
      <div><Lbl>Exercise Name *</Lbl><input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Barbell Back Squat" style={fs()} /></div>

      {/* Description */}
      <div><Lbl>Description / Coaching Cue</Lbl><textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Form tips, common mistakes, range of motion notes..." style={{ ...fs(), minHeight: 70, resize: 'vertical' }} /></div>

      {/* Sets + Reps */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div><Lbl>Default Sets</Lbl><input type="number" value={sets} onChange={e => setSets(e.target.value)} min={1} max={20} style={fs()} /></div>
        <div><Lbl>Default Reps / Duration</Lbl><input type="text" value={reps} onChange={e => setReps(e.target.value)} placeholder='e.g. "8-12" or "30 sec"' style={fs()} /></div>
      </div>

      {/* Impact areas */}
      <div>
        <Lbl>Impact Areas <span style={{ textTransform: 'none', fontWeight: 400 }}>(comma-separated)</span></Lbl>
        <input type="text" value={impactText} onChange={e => setImpactText(e.target.value)} placeholder="e.g. quads, glutes, hamstrings" style={fs()} />
      </div>

      {/* Audio recorder */}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
        <AudioRecorder
          existingUrl={clearAudio ? null : initial?.audio_url}
          onRecorded={blob => { setAudioBlob(blob); setClearAudio(false) }}
          onClear={() => { setAudioBlob(null); setClearAudio(true) }}
        />
      </div>

      {err && <div style={{ fontSize: 12, color: 'var(--red)' }}>⚠ {err}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={saving} style={{ flex: 1, padding: '10px 0', borderRadius: 9, fontSize: 13, fontWeight: 700, border: 'none', cursor: saving ? 'not-allowed' : 'pointer', background: saving ? 'rgba(185,249,79,0.15)' : 'var(--green)', color: 'var(--on-accent)' }}>
          {saving ? 'Saving…' : initial ? 'Update Exercise' : 'Add to Library'}
        </button>
        <button type="button" onClick={onCancel} style={{ padding: '10px 14px', borderRadius: 9, fontSize: 13, fontWeight: 600, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}>
          Cancel
        </button>
      </div>
    </form>
  )
}

// ─── Exercise Library Panel ───────────────────────────────────────────────────

function LibraryPanel({ exercises, saving, onOpen, onAdd, onUpdate, onRemove }: {
  exercises:    ExerciseLibraryItem[]
  saving:       boolean
  onOpen:       (exercise: ExerciseLibraryItem) => void
  onAdd:        (item: NewExerciseLibraryItem, blob: Blob | null) => Promise<void>
  onUpdate:     (id: number, item: Partial<NewExerciseLibraryItem>, blob: Blob | null) => Promise<void>
  onRemove:     (id: number, audioUrl?: string | null) => Promise<void>
}) {
  const [showForm,  setShowForm]  = useState(false)
  const [editItem,  setEditItem]  = useState<ExerciseLibraryItem | null>(null)
  const [filterType, setFilterType] = useState<ExerciseType | 'all'>('all')
  const [searchQ,   setSearchQ]   = useState('')

  const visible = exercises.filter(ex => {
    const typeOk   = filterType === 'all' || ex.exercise_type === filterType
    const searchOk = !searchQ || ex.name.toLowerCase().includes(searchQ.toLowerCase()) || ex.impact_areas.some(a => a.toLowerCase().includes(searchQ.toLowerCase()))
    return typeOk && searchOk
  })

  const renderEx = (ex: ExerciseLibraryItem) => {
    const info = EXERCISE_TYPE_LABELS[ex.exercise_type]
    return (
      <div
        key={ex.id}
        onClick={() => onOpen(ex)}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(ex) } }}
        style={{ background: 'var(--surface)', borderRadius: 22, marginBottom: 8, overflow: 'hidden', cursor: 'pointer' }}
      >
        <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 16, flexShrink: 0 }}>{info.icon}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ex.name}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: info.color, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{info.label}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{ex.default_sets} sets · {ex.default_reps}</span>
              {ex.audio_url && <span style={{ fontSize: 10, color: 'var(--amber)' }}>🎙 audio</span>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
            <button onClick={e => { e.stopPropagation(); setEditItem(ex); setShowForm(false) }} aria-label={`Edit ${ex.name}`} style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 999, color: 'var(--blue)', fontSize: 11, padding: '5px 10px', cursor: 'pointer' }}>✏</button>
            <button onClick={async e => { e.stopPropagation(); if (window.confirm(`Delete "${ex.name}"? This removes it from all workout plans.`)) await onRemove(ex.id, ex.audio_url) }} aria-label={`Delete ${ex.name}`} style={{ background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 999, color: 'var(--red)', fontSize: 11, padding: '5px 10px', cursor: 'pointer' }}>🗑</button>
            <span style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: '24px' }}>›</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      {/* Search */}
      <input type="text" value={searchQ} onChange={e => setSearchQ(e.target.value)}
        placeholder="Search exercises or muscle groups…"
        style={{ ...fs(), marginBottom: 10 }} />

      {/* Type filter + Add */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
        <button onClick={() => setFilterType('all')} style={{ padding: '6px 12px', borderRadius: 999, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', border: `1.5px solid ${filterType === 'all' ? 'var(--text-secondary)' : 'var(--border)'}`, background: filterType === 'all' ? 'rgba(100,100,100,0.12)' : 'var(--surface)', color: filterType === 'all' ? 'var(--text-secondary)' : 'var(--text-muted)' }}>All</button>
        {EXERCISE_TYPES.map(et => {
          const info   = EXERCISE_TYPE_LABELS[et]
          const active = filterType === et
          return <button key={et} onClick={() => setFilterType(et)} style={{ padding: '6px 12px', borderRadius: 999, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', border: `1.5px solid ${active ? info.color : 'var(--border)'}`, background: active ? `${info.color}18` : 'var(--surface)', color: active ? info.color : 'var(--text-muted)' }}>{info.icon}</button>
        })}
        <button onClick={() => { setShowForm(true); setEditItem(null) }} style={{ marginLeft: 'auto', padding: '8px 16px', borderRadius: 999, fontSize: 12, fontWeight: 700, border: 'none', background: 'var(--green)', color: 'var(--on-accent)', cursor: 'pointer', fontFamily: 'inherit' }}>+ New Exercise</button>
      </div>

      {/* Add/Edit form */}
      {(showForm || editItem) && (
        <Card style={{ marginBottom: 14, borderColor: editItem ? 'rgba(255,255,255,0.3)' : 'rgba(185,249,79,0.3)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: editItem ? 'var(--blue)' : 'var(--green)', marginBottom: 12 }}>
            {editItem ? `✏ Edit: ${editItem.name}` : '➕ New Exercise'}
          </div>
          <ExerciseForm
            initial={editItem ?? undefined}
            saving={saving}
            onSave={async (item, blob) => {
              if (editItem) await onUpdate(editItem.id, item, blob)
              else await onAdd(item, blob)
              setShowForm(false); setEditItem(null)
            }}
            onCancel={() => { setShowForm(false); setEditItem(null) }}
          />
        </Card>
      )}

      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>{visible.length} exercise{visible.length !== 1 ? 's' : ''}</div>

      {groupByArea(visible, ex => ex).map(g => (
        <div key={g.key || 'untagged'} style={{ marginBottom: 8 }}>
          <AreaHeader label={g.label} count={g.items.length} size={11} />
          {g.items.map(renderEx)}
        </div>
      ))}
    </div>
  )
}

// ─── Day workout card ─────────────────────────────────────────────────────────

const smallBtn = (color: string, bg: string, border: string): React.CSSProperties => ({
  padding: '7px 14px', borderRadius: 999, fontSize: 11, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'inherit', color, background: bg, border: `1px solid ${border}`,
})

function DayWorkout({
  day, slots, exercises, saving, weekStart, dayDone, isToday, expanded, today,
  onToggleExpand, onAdd, onRemove, onToggle, onDayToggle, onCopy, onClearDay, onInspectExercise,
}: {
  day:            Weekday
  slots:          import('../types').WorkoutSlot[]
  exercises:      ExerciseLibraryItem[]
  saving:         boolean
  weekStart:      string
  dayDone:        boolean
  isToday:        boolean
  expanded:       boolean
  today:          { weekStart: string; weekday: Weekday }
  onToggleExpand: () => void
  onAdd:          (exerciseId: number) => Promise<void>
  onRemove:       (id: number) => Promise<void>
  onToggle:       (id: number, completed: boolean) => Promise<void>
  onDayToggle:    (completed: boolean) => Promise<void>
  onCopy:         (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  onClearDay:     () => Promise<void>
  onInspectExercise: (exerciseId: number) => void
}) {
  const [showPicker, setShowPicker] = useState(false)
  const [searchQ,    setSearchQ]    = useState('')
  const [selectedRaw, setSelected]  = useState<Set<number>>(new Set())
  const [notice,     setNotice]     = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 2800)
    return () => clearTimeout(t)
  }, [notice])

  const filtered = exercises.filter(ex =>
    !searchQ || ex.name.toLowerCase().includes(searchQ.toLowerCase()) || ex.exercise_type.includes(searchQ.toLowerCase()) || ex.impact_areas.some(a => a.toLowerCase().includes(searchQ.toLowerCase()))
  )

  const pickerGroups = groupByArea(filtered, ex => ex)

  // Day's exercises organised by impacted muscle area
  const slotGroups = groupByArea(slots, sl => sl.exercise)

  // Only count selections for slots that still exist (removed / cleared ones drop out)
  const selected = new Set([...selectedRaw].filter(id => slots.some(s => s.id === id)))
  const completedCount = slots.filter(s => s.completed).length
  const selCount       = selected.size
  const isTodayTarget  = today.weekStart === weekStart && today.weekday === day

  const toggleSelect = (id: number) =>
    setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const doCopy = async (targetWeekStart: string, targetWeekday: Weekday, label: string) => {
    const ids = [...selected]
    try {
      const n = await onCopy(ids, targetWeekStart, targetWeekday)
      setNotice({ text: `Copied ${n} exercise${n !== 1 ? 's' : ''} to ${label}` })
      setSelected(new Set())
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : 'Copy failed', error: true })
    }
  }

  const doClear = async () => {
    if (!window.confirm(`Delete all ${slots.length} exercise${slots.length !== 1 ? 's' : ''} on ${day}?`)) return
    try { await onClearDay(); setSelected(new Set()) }
    catch (e) { setNotice({ text: e instanceof Error ? e.message : 'Delete failed', error: true }) }
  }

  return (
    <div style={{ marginBottom: expanded ? 20 : 8 }}>
      {/* Day header — tap anywhere to collapse / expand */}
      <div
        onClick={onToggleExpand}
        role="button"
        aria-expanded={expanded}
        style={{
          display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: expanded ? 10 : 0,
          cursor: 'pointer', padding: '14px 18px', borderRadius: 24,
          background: isToday && !dayDone ? 'var(--text-primary)' : 'var(--surface)',
          color: isToday && !dayDone ? 'var(--on-accent)' : 'var(--text-primary)',
          boxShadow: dayDone ? 'inset 0 0 0 1.5px var(--green)' : 'none',
          transition: 'background 0.2s',
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" style={{ flexShrink: 0, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s', opacity: 0.6 }}>
          <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div className="display" style={{ fontSize: 22, lineHeight: 1, color: dayDone ? 'var(--green)' : 'inherit' }}>{day}</div>
        <div style={{ fontSize: 11, opacity: 0.55, fontFamily: 'var(--font-mono)' }}>{dayDate(weekStart, day)}</div>
        {isToday && (
          <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--on-accent)', background: dayDone ? 'var(--green)' : 'var(--green)', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Today</span>
        )}
        <div style={{ flex: 1 }} />
        {slots.length > 0 && (
          <button
            onClick={e => { e.stopPropagation(); void onDayToggle(!dayDone) }}
            disabled={saving}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '5px 12px', borderRadius: 999, border: 'none', cursor: 'pointer',
              fontSize: 11, fontWeight: 800, transition: 'all 0.2s',
              background: dayDone ? 'var(--green)' : isToday ? 'rgba(0,0,0,0.12)' : 'var(--bg-input)',
              color: dayDone ? 'var(--on-accent)' : 'inherit',
            }}
          >
            {dayDone ? '✓ Done' : `${completedCount}/${slots.length}`}
          </button>
        )}
        {slots.length === 0 && <span style={{ fontSize: 11, opacity: 0.5 }}>Rest</span>}
        {/* Capsule progress */}
        {slots.length > 0 && (
          <div style={{ flexBasis: '100%', height: 8, borderRadius: 999, background: isToday && !dayDone ? 'rgba(0,0,0,0.12)' : 'var(--bg-track)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(completedCount / slots.length) * 100}%`, borderRadius: 999, background: dayDone ? 'var(--green)' : 'var(--amber)', transition: 'width 0.3s' }} />
          </div>
        )}
        {/* Collapsed: show the muscle areas the day works */}
        {!expanded && slotGroups.length > 0 && (
          <div style={{ flexBasis: '100%', fontSize: 11, opacity: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {slotGroups.map(g => g.label).join(' · ')}
          </div>
        )}
      </div>

      {expanded && (
        <>
          {/* Day toolbar: select all / delete all */}
          {slots.length > 0 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Tap an exercise to select it</span>
              <div style={{ flex: 1 }} />
              <button
                onClick={() => setSelected(selCount === slots.length ? new Set() : new Set(slots.map(s => s.id)))}
                style={smallBtn('var(--text-secondary)', 'var(--bg-input)', 'var(--border)')}
              >
                {selCount === slots.length ? 'Deselect all' : 'Select all'}
              </button>
              <button
                onClick={() => void doClear()}
                disabled={saving}
                style={smallBtn('var(--red)', 'rgba(248,113,113,0.08)', 'rgba(248,113,113,0.3)')}
              >
                🗑 Delete all
              </button>
            </div>
          )}

          {/* Selection action bar */}
          {selCount > 0 && (
            <div style={{ background: 'var(--surface)', boxShadow: 'inset 0 0 0 1.5px var(--text-primary)', borderRadius: 24, padding: 14, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <span className="display" style={{ fontSize: 16, color: 'var(--text-primary)' }}>{selCount} selected</span>
                <div style={{ flex: 1 }} />
                {!isTodayTarget && (
                  <button
                    onClick={() => void doCopy(today.weekStart, today.weekday, 'today')}
                    disabled={saving}
                    style={{ ...smallBtn('var(--on-accent)', 'var(--green)', 'var(--green)'), padding: '8px 16px' }}
                  >
                    📋 Copy to today
                  </button>
                )}
                <button onClick={() => setSelected(new Set())} style={smallBtn('var(--text-muted)', 'transparent', 'var(--border)')}>Clear</button>
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 5 }}>Copy to…</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {WEEKDAYS.filter(d => d !== day).map(d => (
                  <button
                    key={d}
                    onClick={() => void doCopy(weekStart, d, d)}
                    disabled={saving}
                    style={smallBtn('var(--text-primary)', 'var(--bg-input)', 'var(--border)')}
                  >
                    {d.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {notice && (
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: notice.error ? 'var(--red)' : 'var(--green)' }}>
              {notice.error ? '⚠ ' : '✓ '}{notice.text}
            </div>
          )}

          {/* Exercise slots, grouped by impacted area */}
          {slotGroups.map(({ key, label, items }) => {
            return (
              <div key={key || 'untagged'} style={{ marginBottom: 6 }}>
                <AreaHeader label={label} count={items.length} />
                {items.map(slot => {
                  const done = slot.completed
                  const sel  = selected.has(slot.id)
                  return (
                    <div
                      key={slot.id}
                      onClick={() => toggleSelect(slot.id)}
                      style={{
                        background: 'var(--surface)',
                        boxShadow: sel ? 'inset 0 0 0 2px var(--text-primary)' : done ? 'inset 0 0 0 1px rgba(185,249,79,0.35)' : 'none',
                        borderRadius: 22, padding: '14px 14px', marginBottom: 8,
                        display: 'flex', alignItems: 'flex-start', gap: 8,
                        opacity: done ? 0.85 : 1, transition: 'all 0.2s', cursor: 'pointer',
                      }}
                    >
                      {/* Done checkbox (unchanged behaviour) */}
                      <button
                        onClick={e => { e.stopPropagation(); void onToggle(slot.id, !done) }}
                        disabled={saving}
                        aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                        style={{
                          flexShrink: 0, marginTop: 1,
                          width: 30, height: 30, borderRadius: '50%',
                          border: `2px solid ${done ? 'var(--green)' : 'var(--checkbox-off)'}`,
                          background: done ? 'var(--green)' : 'transparent',
                          cursor: 'pointer', display: 'flex', alignItems: 'center',
                          justifyContent: 'center', transition: 'all 0.18s',
                        }}
                      >
                        {done && <span style={{ color: 'var(--on-accent)', fontSize: 14, fontWeight: 800, lineHeight: 1 }}>✓</span>}
                      </button>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{
                          fontSize: 15, fontWeight: 700,
                          color: done ? 'var(--text-muted)' : 'var(--text-primary)',
                          textDecoration: done ? 'line-through' : 'none',
                          transition: 'all 0.2s',
                        }}>
                          {slot.exercise.name}
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 11px', borderRadius: 999, background: done ? 'var(--bg-input)' : 'var(--green)', color: done ? 'var(--text-muted)' : 'var(--on-accent)' }}>
                            {slot.custom_sets ?? slot.exercise.default_sets} sets
                          </span>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 11px', borderRadius: 999, background: 'var(--bg-input)', color: done ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                            {slot.custom_reps ?? slot.exercise.default_reps} reps
                          </span>
                        </div>
                        {slot.exercise.impact_areas.length > 1 && (
                          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                            also {slot.exercise.impact_areas.slice(1, 4).join(' · ')}
                          </div>
                        )}
                      </div>

                      <button
                        onClick={e => { e.stopPropagation(); onInspectExercise(slot.exercise.id) }}
                        aria-label={`View ${slot.exercise.name} details`}
                        title="View exercise details"
                        style={{ background: 'var(--bg-input)', border: 'none', borderRadius: '50%', color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, fontStyle: 'italic', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontFamily: 'serif' }}
                      >i</button>

                                            <button onClick={e => { e.stopPropagation(); void onRemove(slot.id) }} disabled={saving} style={{ background: 'var(--bg-input)', border: 'none', borderRadius: '50%', color: 'var(--red)', fontSize: 15, width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>×</button>
                    </div>
                  )
                })}
              </div>
            )
          })}

          {/* Add exercise picker */}
          {!showPicker ? (
            <button onClick={() => setShowPicker(true)} style={{ width: '100%', padding: '13px 16px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer', textAlign: 'center', justifyContent: 'center', border: '1.5px dashed var(--green)', background: 'transparent', color: 'var(--green)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}>
              💪 Add exercise
            </button>
          ) : (
            <div style={{ background: 'var(--surface)', borderRadius: 24, padding: 14 }}>
              <input type="text" value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Search exercises…" style={{ ...fs(), marginBottom: 10 }} autoFocus />
              <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                {pickerGroups.map(g => (
                  <div key={g.key || 'untagged'} style={{ marginBottom: 10 }}>
                    <AreaHeader label={g.label} count={g.items.length} />
                    {g.items.map(ex => (
                      <button key={ex.id} onClick={async () => { await onAdd(ex.id); setShowPicker(false); setSearchQ('') }} disabled={saving} style={{ width: '100%', padding: '11px 14px', borderRadius: 18, marginBottom: 5, fontSize: 13, fontWeight: 600, cursor: 'pointer', textAlign: 'left', background: 'var(--bg-input)', border: 'none', color: 'var(--text-primary)', fontFamily: 'inherit' }}>
                        <div>{ex.name}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>{ex.default_sets} sets · {ex.default_reps}{ex.impact_areas.length > 1 ? ` · also ${ex.impact_areas.slice(1, 3).join(', ')}` : ''}</div>
                      </button>
                    ))}
                  </div>
                ))}
                {filtered.length === 0 && <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--text-muted)', fontSize: 13 }}>No exercises found</div>}
              </div>
              <button onClick={() => { setShowPicker(false); setSearchQ('') }} style={{ marginTop: 8, background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer' }}>Cancel</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function WorkoutPlanner() {
  const [weekStart,   setWeekStart]   = useState(currentMondayISO)
  const [tab,         setTab]         = useState<'overview' | 'plan' | 'library'>('plan')
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(null)
  const [detailEditItem, setDetailEditItem] = useState<ExerciseLibraryItem | null>(null)
  const [showPicker,  setShowPicker]  = useState(false)
  const pickerRef                     = useRef<HTMLDivElement>(null)

  const { exercises, loading: libLoading, error: libError, saving: libSaving, add, update, remove } = useExerciseLibrary()
  const { slots, dayCompletions, loading: planLoading, error: planError, saving: planSaving, addSlot, toggleCompleted, markDayDone, removeSlot, copySlots, clearDay } = useWorkoutPlan(weekStart)
  const { lastPerformed, loading: lastPerformedLoading, error: lastPerformedError } = useLastPerformed(selectedExerciseId)

  // Today (real calendar day) — target for "Copy to today"
  const today = { weekStart: currentMondayISO(), weekday: WEEKDAYS[(new Date().getDay() + 6) % 7] as Weekday }

  // Which days are expanded. Default: today (if viewing the current week), else all collapsed.
  const defaultExpanded = (ws: string): Set<Weekday> =>
    ws === today.weekStart ? new Set<Weekday>([today.weekday]) : new Set<Weekday>()
  // Overrides are tied to the week they were made in; changing week falls back to the default
  const [expandState, setExpandState] = useState<{ week: string; days: Set<Weekday> } | null>(null)
  const expandedDays = expandState && expandState.week === weekStart ? expandState.days : defaultExpanded(weekStart)
  const setExpandedDays = (days: Set<Weekday>) => setExpandState({ week: weekStart, days })
  const toggleDay = (d: Weekday) => {
    const n = new Set(expandedDays); if (n.has(d)) n.delete(d); else n.add(d); setExpandedDays(n)
  }
  const allExpanded = expandedDays.size === WEEKDAYS.length

  const slotsFor = (day: Weekday) => slots.filter(s => s.weekday === day).sort((a, b) => a.sort_order - b.sort_order)

  // Save exercise — handles audio upload then save
  const handleAdd = useCallback(async (item: NewExerciseLibraryItem, blob: Blob | null) => {
    let audioUrl = item.audio_url
    if (blob) {
      try { audioUrl = await uploadAudio(blob, item.name) }
      catch (e) { console.error('Audio upload failed:', e) }
    }
    await add({ ...item, audio_url: audioUrl ?? null })
  }, [add])

  const handleUpdate = useCallback(async (id: number, item: Partial<NewExerciseLibraryItem>, blob: Blob | null) => {
    let audioUrl = item.audio_url
    if (blob) {
      try { audioUrl = await uploadAudio(blob, item.name ?? 'exercise') }
      catch (e) { console.error('Audio upload failed:', e) }
    }
    await update(id, { ...item, audio_url: audioUrl ?? null })
  }, [update])

  const selectedExercise = selectedExerciseId !== null
    ? exercises.find(ex => ex.id === selectedExerciseId) ?? null
    : null
  const detailOpen = selectedExercise !== null

  const openExercise = (ex: ExerciseLibraryItem) => {
    setDetailEditItem(null)
    setSelectedExerciseId(ex.id)
  }

  const closeExercise = () => {
    setSelectedExerciseId(null)
    setDetailEditItem(null)
  }

  const handlePlanExercise = async (ex: ExerciseLibraryItem) => {
    await addSlot({ weekStart: today.weekStart, weekday: today.weekday, exerciseId: ex.id })
    closeExercise()
    setExpandedDays(new Set<Weekday>([today.weekday]))
    setTab('plan')
  }

  return (
    <div className="fade-in" style={{ maxWidth: detailOpen ? 1120 : 680, margin: '0 auto' }}>
      {detailOpen && selectedExercise ? (
        detailEditItem?.id === selectedExercise.id ? (
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <button onClick={() => setDetailEditItem(null)} className="exercise-detail-back" type="button">
              <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>←</span> {selectedExercise.name}
            </button>
            <Card style={{ marginBottom: 14, borderColor: 'rgba(255,255,255,0.3)' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--blue)', marginBottom: 12 }}>
                ✏ Edit: {selectedExercise.name}
              </div>
              <ExerciseForm
                initial={selectedExercise}
                saving={libSaving}
                onSave={async (item, blob) => {
                  await handleUpdate(selectedExercise.id, item, blob)
                  setDetailEditItem(null)
                }}
                onCancel={() => setDetailEditItem(null)}
              />
            </Card>
          </div>
        ) : (
          <ExerciseDetail
            exercise={selectedExercise}
            saving={libSaving}
            backLabel={tab === 'plan' ? 'Week Plan' : 'Library'}
            lastPerformed={lastPerformed}
            lastPerformedLoading={lastPerformedLoading}
            lastPerformedError={lastPerformedError}
            onBack={closeExercise}
            onEdit={() => setDetailEditItem(selectedExercise)}
            onDelete={async () => {
              await remove(selectedExercise.id, selectedExercise.audio_url)
              closeExercise()
            }}
            onPlan={handlePlanExercise}
          />
        )
      ) : (
        <>
      {/* ── Tabs ── */}
      {!detailOpen && (
      <div style={{ display: 'flex', gap: 6, marginBottom: 18, overflowX: 'auto' }}>
        {([
          ['overview', 'Overview'],
          ['plan',     'Week Plan'],
          ['library',  'Library'],
        ] as const).map(([t, label]) => (
          <button key={t} onClick={() => { setTab(t); closeExercise() }} style={{ flex: 1, padding: '12px 8px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: 'none', fontFamily: 'inherit', transition: 'all 0.2s', whiteSpace: 'nowrap', background: tab === t ? 'var(--green)' : 'var(--surface)', color: tab === t ? 'var(--on-accent)' : 'var(--text-secondary)' }}>
            {label}
          </button>
        ))}
      </div>
      )}

      {/* ── Overview tab ── */}
      {tab === 'overview' && <WorkoutCalendar />}

      {/* ── Week Plan ── */}
      {tab === 'plan' && (
        <>
          {/* Week navigation */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <button onClick={() => setWeekStart(w => addWeeks(w, -1))} aria-label="Previous week" style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', cursor: 'pointer', fontSize: 18, flexShrink: 0 }}>←</button>

            <div ref={pickerRef} style={{ position: 'relative', textAlign: 'center', flex: 1 }}>
              <button onClick={() => setShowPicker(v => !v)} style={{ background: 'var(--surface)', border: 'none', cursor: 'pointer', padding: '8px 18px', borderRadius: 999, color: 'var(--text-primary)', width: '100%' }}>
                <div className="display" style={{ fontSize: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  {formatWeekRange(weekStart)}
                  <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{showPicker ? '▲' : '▼'}</span>
                </div>
              </button>
              {showPicker && (
                <WeekPicker value={weekStart} onChange={iso => { setWeekStart(iso); setShowPicker(false) }} onClose={() => setShowPicker(false)} />
              )}
            </div>

            <button onClick={() => setWeekStart(w => addWeeks(w, 1))} aria-label="Next week" style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', cursor: 'pointer', fontSize: 18, flexShrink: 0 }}>→</button>
          </div>

          {/* Week progress — dashboard card with capsule bars */}
          {!planLoading && !libLoading && !planError && !libError && (() => {
            const doneN  = slots.filter(x => x.completed).length
            const maxN   = Math.max(1, ...WEEKDAYS.map(d => slotsFor(d).length))
            return (
              <div style={{ background: 'var(--surface)', borderRadius: 24, padding: '18px 18px 14px', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 14 }}>
                  <div>
                    <div className="display" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Week progress</div>
                    <div className="display" style={{ fontSize: 44, lineHeight: 1.05, color: 'var(--text-primary)' }}>
                      <span style={{ color: 'var(--green)' }}>{doneN}</span><span style={{ color: 'var(--text-muted)', fontSize: 28 }}>/{slots.length}</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--green)', marginRight: 6 }} />Done</span>
                    <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--amber)', marginRight: 6 }} />To do</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', height: 84 }}>
                  {WEEKDAYS.map(d => {
                    const total = slotsFor(d).length
                    const dn    = slotsFor(d).filter(x => x.completed).length
                    const h     = total === 0 ? 14 : 28 + (total / maxN) * 56
                    return (
                      <button key={d} onClick={() => setExpandedDays(new Set<Weekday>([d]))} aria-label={`${d}: ${dn} of ${total} done`}
                        style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}>
                        <div style={{ width: '100%', height: h, borderRadius: 999, background: total === 0 ? 'var(--bg-track)' : 'var(--amber)', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                          {total > 0 && <div style={{ width: '100%', height: `${(dn / total) * 100}%`, background: 'var(--green)', borderRadius: 999, transition: 'height 0.3s' }} />}
                        </div>
                      </button>
                    )
                  })}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  {WEEKDAYS.map(d => {
                    const isT = today.weekStart === weekStart && today.weekday === d
                    return (
                      <div key={d} style={{ flex: 1, textAlign: 'center', fontSize: 10, fontWeight: 800, color: isT ? 'var(--on-accent)' : 'var(--text-muted)', background: isT ? 'var(--text-primary)' : 'transparent', borderRadius: 999, padding: '2px 0' }}>{d.slice(0, 1)}</div>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {(planLoading || libLoading) && (
            <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>Loading…</div>
          )}
          {(planError || libError) && (
            <div style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.3)', borderRadius: 10, padding: 14, fontSize: 13, color: 'var(--red)', marginBottom: 14 }}>{planError ?? libError}</div>
          )}

          {!planLoading && !libLoading && !planError && !libError && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
              <button
                onClick={() => setExpandedDays(allExpanded ? new Set() : new Set<Weekday>(WEEKDAYS))}
                style={{ background: 'var(--surface)', border: 'none', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', padding: '7px 14px', borderRadius: 999 }}
              >
                {allExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
          )}

          {!planLoading && !libLoading && !planError && !libError && WEEKDAYS.map(day => (
            <DayWorkout
              key={day}
              day={day}
              slots={slotsFor(day)}
              exercises={exercises}
              saving={planSaving}
              weekStart={weekStart}
              dayDone={dayCompletions.some(d => d.weekday === day && d.completed)}
              isToday={today.weekStart === weekStart && today.weekday === day}
              expanded={expandedDays.has(day)}
              today={today}
              onToggleExpand={() => toggleDay(day)}
              onCopy={copySlots}
              onClearDay={() => clearDay(weekStart, day)}
              onAdd={exId => addSlot({ weekStart, weekday: day, exerciseId: exId })}
              onRemove={removeSlot}
              onInspectExercise={id => {
                const ex = exercises.find(e => e.id === id)
                if (ex) openExercise(ex)
              }}
              onToggle={(id, completed) => toggleCompleted(id, completed, day, weekStart, slots)}
              onDayToggle={completed => markDayDone(weekStart, day, completed)}
            />
          ))}
        </>
      )}

      {/* ── Exercise Library ── */}
      {tab === 'library' && (
        <>
          {libLoading && <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: 13 }}>Loading library…</div>}
          {libError && <div style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.3)', borderRadius: 10, padding: 14, fontSize: 13, color: 'var(--red)', marginBottom: 14 }}>{libError}</div>}
          {!libLoading && (
            <LibraryPanel
              exercises={exercises}
              saving={libSaving}
              onOpen={openExercise}
              onAdd={handleAdd}
              onUpdate={handleUpdate}
              onRemove={remove}
            />
          )}
        </>
      )}
        </>
      )}
    </div>
  )
}
