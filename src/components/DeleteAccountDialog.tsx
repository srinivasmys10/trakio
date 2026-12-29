import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { deleteAccount } from '../lib/deleteAccount'
import { toErrorMessage } from '../lib/errors'
import Icon from './Icon'

interface Props {
  open: boolean
  onClose: () => void
}

/** Two-step confirmation before permanently deleting the account and its data. */
export default function DeleteAccountDialog({ open, onClose }: Props) {
  // Mount the inner dialog only while open so each opening starts with fresh state.
  return open ? <DeleteAccountDialogBody onClose={onClose} /> : null
}

function DeleteAccountDialogBody({ onClose }: { onClose: () => void }) {
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const descId = useId()
  const inputId = useId()

  useEffect(() => {
    const timer = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(timer)
  }, [])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const confirmed = confirmation.trim().toUpperCase() === 'DELETE'

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!confirmed || busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteAccount()
      window.location.assign('/')
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not delete your account. Please try again.'))
      setBusy(false)
    }
  }

  return (
    <div className="delete-account__backdrop" role="presentation" onClick={() => { if (!busy) onClose() }}>
      <div
        className="delete-account"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={event => event.stopPropagation()}
      >
        <div className="delete-account__head">
          <span className="delete-account__icon" aria-hidden="true"><Icon name="alert" size={22} /></span>
          <h2 id={titleId} className="delete-account__title">Delete account?</h2>
          <button type="button" className="settings-menu__close" aria-label="Close" onClick={onClose} disabled={busy}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <p id={descId} className="delete-account__body">
          This permanently deletes your Trakio account, runs, routes, workout plans, saved splits,
          mode data and feature requests. It cannot be undone.
        </p>
        <form onSubmit={event => { void submit(event) }}>
          <label htmlFor={inputId} className="delete-account__label">
            Type <strong>DELETE</strong> to confirm
          </label>
          <input
            ref={inputRef}
            id={inputId}
            className="delete-account__input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={confirmation}
            disabled={busy}
            onChange={event => setConfirmation(event.target.value)}
          />
          {error ? <p className="delete-account__error" role="alert">{error}</p> : null}
          <div className="delete-account__actions">
            <button type="button" className="delete-account__cancel" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="delete-account__confirm" disabled={!confirmed || busy}>
              {busy ? 'Deleting account…' : 'Delete account permanently'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
