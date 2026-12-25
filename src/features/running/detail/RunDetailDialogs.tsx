import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MAX_NOTES_LENGTH, MAX_TITLE_LENGTH, type RunActivityDetails } from '../../../lib/running/activityRecord'
import { toErrorMessage } from '../../../lib/errors'
import { RPE_LABELS } from './runDetailModel'

// ─── Dialogs for the run detail page ──────────────────────────────────────────
// Native <dialog> opened with showModal(): focus is trapped, Escape and the
// Android back button close it (the native back handler cancels open dialogs
// first), and focus returns to the element that opened it.

export function DetailDialog({ title, description, onClose, children, footer }: {
  title: string
  description?: string
  onClose: () => void
  children?: ReactNode
  footer: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = ref.current
    const opener = typeof document !== 'undefined' ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="rd-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => { event.preventDefault(); closeRef.current() }}
      onClick={(event) => { if (event.target === event.currentTarget) closeRef.current() }}
    >
      <div className="rd-dialog__inner">
        <h2 id={titleId} className="rd-dialog__title">{title}</h2>
        {description ? <p id={descId} className="rd-dialog__desc">{description}</p> : null}
        {children}
        <div className="rd-dialog__foot">{footer}</div>
      </div>
    </dialog>
  )
}

export function EditRunDialog({ initial, onSave, onClose }: {
  initial: RunActivityDetails
  onSave: (details: RunActivityDetails) => Promise<void>
  onClose: () => void
}) {
  const formId = useId()
  const [title, setTitle] = useState(initial.title)
  const [notes, setNotes] = useState(initial.notes ?? '')
  const [rpe, setRpe] = useState(initial.rpe === null ? '' : String(initial.rpe))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave({ title, notes: notes || null, rpe: rpe === '' ? null : Number(rpe) })
      onClose()
    } catch (e) {
      setError(toErrorMessage(e, 'Could not save those changes.'))
      setSaving(false)
    }
  }

  return (
    <DetailDialog
      title="Edit run"
      description="Distance, time and route are measured and can't be changed."
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="rd-btn" form={formId} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      )}
    >
      <form id={formId} className="rd-form" onSubmit={(e) => { void submit(e) }}>
        <label className="rd-field">
          <span>Title</span>
          <input type="text" value={title} maxLength={MAX_TITLE_LENGTH} onChange={e => setTitle(e.target.value)} autoComplete="off" />
        </label>
        <label className="rd-field">
          <span>Notes</span>
          <textarea value={notes} maxLength={MAX_NOTES_LENGTH} rows={4} onChange={e => setNotes(e.target.value)} />
          <small>{notes.length}/{MAX_NOTES_LENGTH}</small>
        </label>
        <label className="rd-field">
          <span>Effort (RPE)</span>
          <select value={rpe} onChange={e => setRpe(e.target.value)}>
            <option value="">Not set</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
              <option key={n} value={String(n)}>{n} · {RPE_LABELS[n]}</option>
            ))}
          </select>
        </label>
        {error ? <p role="alert" className="rd-form__error">{error}</p> : null}
      </form>
    </DetailDialog>
  )
}

export function ConfirmDeleteDialog({ title, onConfirm, onClose }: {
  title: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <DetailDialog
      title="Delete this run?"
      description={`“${title}” and its route will be removed from every device. You can undo straight after.`}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="rd-btn rd-btn--danger" onClick={onConfirm}>Delete run</button>
        </>
      )}
    />
  )
}
