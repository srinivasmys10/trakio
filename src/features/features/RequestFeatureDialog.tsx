import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { toErrorMessage } from '../../lib/errors'
import Icon from '../../components/Icon'
import {
  FEATURE_REQUEST_MAX_LENGTH, submitFeatureRequest, validateFeatureRequest,
  type FeatureRequest,
} from '../../lib/featureRequests'
import './features.css'

interface RequestFeatureDialogProps {
  open: boolean
  onClose: () => void
  onSubmitted: (request: FeatureRequest) => void
}

/**
 * One multiline text box for feature requests. Uses a native modal <dialog>
 * (focus trap + Escape) and keeps the typed text when sending fails.
 */
export default function RequestFeatureDialog({ open, onClose, onSubmitted }: RequestFeatureDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const descId = useId()
  const textareaId = useId()
  const errorId = useId()
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      textareaRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  const close = () => {
    if (submitting) return
    setBody('')
    setError(null)
    onClose()
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const checked = validateFeatureRequest(body)
    if (!checked.ok) {
      setError(checked.error)
      textareaRef.current?.focus()
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const saved = await submitFeatureRequest(checked.value)
      setBody('')
      onSubmitted(saved)
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not send your feature request. Please try again.'))
      textareaRef.current?.focus()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ft-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <form className="ft-dialog__form" onSubmit={(event) => { void submit(event) }} noValidate>
        <div className="ft-dialog__head">
          <div>
            <p className="ft-kicker">Ideas welcome</p>
            <h2 id={titleId} className="ft-dialog__title">Request a feature</h2>
          </div>
          <button
            type="button"
            className="ft-icon-btn"
            aria-label="Close request feature dialog"
            onClick={close}
            disabled={submitting}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <p id={descId} className="ft-dialog__desc">
          Describe what you would like Trakio to do. Everyone signed in can see requests once sent.
        </p>

        <label className="ft-label" htmlFor={textareaId}>Your request</label>
        <textarea
          ref={textareaRef}
          id={textareaId}
          className="ft-textarea"
          value={body}
          onChange={(event) => {
            setBody(event.target.value)
            if (error) setError(null)
          }}
          maxLength={FEATURE_REQUEST_MAX_LENGTH}
          rows={6}
          placeholder="e.g. Add a weekly mileage goal on the Running page"
          disabled={submitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${descId} ${errorId}` : descId}
        />

        {error ? (
          <p id={errorId} className="ft-form-error" role="alert"><Icon name="alert" size={14} /> {error}</p>
        ) : null}

        <div className="ft-dialog__meta" aria-hidden="true">
          {body.length}/{FEATURE_REQUEST_MAX_LENGTH}
        </div>

        <div className="ft-dialog__actions">
          <button type="button" className="ft-btn" onClick={close} disabled={submitting}>
            Cancel
          </button>
          <button
            type="submit"
            className="ft-btn ft-btn--primary"
            disabled={submitting || body.trim().length === 0}
          >
            {submitting ? 'Sending…' : 'Submit request'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
