import { useId, useState } from 'react'
import { useToast } from '../../components/toastContext'
import { toErrorMessage } from '../../lib/errors'
import {
  MAX_SAVED_SPLITS, MAX_SPLIT_NAME, matchingSaved, sameSplit, suggestSplitName, validateSplitName,
} from '../../lib/savedSplits'
import type { WeekSplit } from '../../lib/weekSplit'
import { useSavedSplits } from './savedSplitsStore'

// ─── My splits: save, load, update, rename and delete named splits ───────────

interface SavedSplitsBarProps {
  owner: string | null
  split: WeekSplit
  onLoad: (split: WeekSplit) => void
  busy: boolean
}

type Editing = { kind: 'new' } | { kind: 'rename'; id: string } | null

export default function SavedSplitsBar({ owner, split, onLoad, busy }: SavedSplitsBarProps) {
  const saved = useSavedSplits(owner)
  const toast = useToast()
  const id = useId()
  // The saved split last loaded or saved here, so edits can be written back to it.
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  if (!owner) return null

  const matched = matchingSaved(saved.splits, split)
  const active = matched ?? saved.splits.find(item => item.id === loadedId) ?? null
  const changed = active !== null && !sameSplit(active.split, split)
  const disabled = busy || working
  const full = saved.splits.length >= MAX_SAVED_SPLITS

  const fail = (title: string, e: unknown) => toast({ title, description: toErrorMessage(e, 'Please try again.'), tone: 'error' })

  const startNew = () => {
    setEditing({ kind: 'new' })
    setName(suggestSplitName(saved.splits))
    setError(null)
  }

  const startRename = () => {
    if (!active) return
    setEditing({ kind: 'rename', id: active.id })
    setName(active.name)
    setError(null)
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editing) return
    const selfId = editing.kind === 'rename' ? editing.id : null
    const problem = validateSplitName(name, saved.splits, selfId)
    if (problem) { setError(problem); return }
    setWorking(true)
    try {
      if (editing.kind === 'new') {
        const created = await saved.create(name, split)
        setLoadedId(created.id)
        toast({ title: `Saved “${created.name}”`, tone: 'success' })
      } else {
        await saved.update(editing.id, { name })
        toast({ title: `Renamed to “${name.trim()}”`, tone: 'success' })
      }
      setEditing(null)
    } catch (e) {
      setError(toErrorMessage(e, 'Could not save that split.'))
    } finally {
      setWorking(false)
    }
  }

  const load = (target: (typeof saved.splits)[number]) => {
    setLoadedId(target.id)
    setEditing(null)
    onLoad(target.split)
  }

  const updateActive = async () => {
    if (!active) return
    setWorking(true)
    try {
      await saved.update(active.id, { split })
      toast({ title: `Updated “${active.name}”`, tone: 'success' })
    } catch (e) {
      fail('Could not update that split', e)
    } finally {
      setWorking(false)
    }
  }

  const removeActive = async () => {
    if (!active) return
    setWorking(true)
    try {
      const removed = await saved.remove(active.id)
      setLoadedId(null)
      setEditing(null)
      if (removed) {
        toast({
          title: `Deleted “${removed.name}”`,
          description: 'Your current week plan is unchanged.',
          tone: 'info',
          action: {
            label: 'Undo',
            onAction: () => {
              saved.restore(removed)
                .then(() => { setLoadedId(removed.id); toast({ title: `Restored “${removed.name}”`, tone: 'success' }) })
                .catch(e => fail('Could not restore that split', e))
            },
          },
        })
      }
    } catch (e) {
      fail('Could not delete that split', e)
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="wb-saved" aria-labelledby={`${id}-title`} role="group">
      <div className="wb-saved__head">
        <span id={`${id}-title`} className="wb-label">My splits</span>
        {saved.loading ? <span className="wb-note" role="status">Loading…</span> : null}
      </div>

      {saved.error ? (
        <p className="wb-note" role="alert">
          {saved.error} <button type="button" className="wb-link" onClick={saved.retry}>Try again</button>
        </p>
      ) : null}

      {saved.splits.length > 0 ? (
        <div className="wb-presets" role="group" aria-label="Saved splits">
          {saved.splits.map(item => (
            <button
              key={item.id}
              type="button"
              className="wb-chip"
              aria-pressed={matched?.id === item.id}
              onClick={() => load(item)}
              disabled={disabled}
              title={`Load “${item.name}”`}
            >
              {item.name}
            </button>
          ))}
        </div>
      ) : !saved.loading && !saved.error ? (
        <p className="wb-note">Save this split under a name to switch back to it later, on any device.</p>
      ) : null}

      {editing ? (
        <form className="wb-name-form" onSubmit={event => void submit(event)}>
          <label htmlFor={`${id}-name`} className="sr-only">{editing.kind === 'new' ? 'Name for this split' : 'New name'}</label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={MAX_SPLIT_NAME}
            onChange={event => { setName(event.target.value); setError(null) }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            placeholder="e.g. Strength block"
            autoFocus
          />
          <button type="submit" className="wb-btn wb-btn--small wb-btn--primary" disabled={disabled}>
            {working ? 'Saving…' : editing.kind === 'new' ? 'Save' : 'Rename'}
          </button>
          <button type="button" className="wb-btn wb-btn--small wb-btn--ghost" onClick={() => setEditing(null)} disabled={working}>Cancel</button>
          {error ? <p id={`${id}-error`} className="wb-error" role="alert">{error}</p> : null}
        </form>
      ) : (
        <div className="wb-saved__actions">
          {matched ? <span className="wb-note">Using “{matched.name}”.</span> : null}
          {active && changed ? (
            <button type="button" className="wb-btn wb-btn--small wb-btn--primary" onClick={() => void updateActive()} disabled={disabled}>
              Update “{active.name}”
            </button>
          ) : null}
          <button
            type="button"
            className="wb-btn wb-btn--small"
            onClick={startNew}
            disabled={disabled || full || saved.loading}
            title={full ? `You can save up to ${MAX_SAVED_SPLITS} splits.` : undefined}
          >
            {saved.splits.length === 0 ? 'Save this split' : 'Save as new'}
          </button>
          {active ? (
            <>
              <button type="button" className="wb-btn wb-btn--small wb-btn--ghost" onClick={startRename} disabled={disabled}>Rename</button>
              <button type="button" className="wb-btn wb-btn--small wb-btn--ghost" onClick={() => void removeActive()} disabled={disabled}>Delete</button>
            </>
          ) : null}
          {full ? <span className="wb-note">You’ve saved the maximum of {MAX_SAVED_SPLITS} splits.</span> : null}
        </div>
      )}
    </div>
  )
}
