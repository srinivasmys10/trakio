import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toErrorMessage } from '../../../lib/errors'
import { isNativeApp } from '../../../lib/native/platform'
import { canShareFiles, saveFile, shareFile, shareText, type DeliveryResult } from '../../../lib/native/shareFile'
import type { StrengthSession } from '../../../types'
import type { Units } from '../../../lib/units'
import {
  SESSION_SNAPSHOT_THEMES, buildSessionSnapshotModel, renderSessionSnapshotImage,
  sessionSnapshotAlt, sessionSnapshotFileName, sessionSnapshotText, type SessionSnapshotImage,
} from './renderSessionSnapshot'

// ─── Share a workout as an image (Phase 3B, lazy chunk) ──────────────────────
// Preview first, with an opt-in notes switch (off by default), then the share
// sheet / Web Share / download. The image is drawn on the device and never
// uploaded; session and exercise notes are the only private free text and stay
// out unless the user turns them on. Bodyweight and health data are never part
// of the session model or this card. If rendering fails, share as text.

type RenderKey = {
  model: ReturnType<typeof buildSessionSnapshotModel>
  dark: boolean
}

type State =
  | { status: 'waiting' }
  | { status: 'ready'; key: RenderKey; image: SessionSnapshotImage; url: string }
  | { status: 'failed'; key: RenderKey; message: string }

type DisplayState = State | { status: 'rendering' }

export default function SessionShareDialog({ session, units, dark, prExerciseIds, onDone, onClose }: {
  session: StrengthSession
  units: Units
  dark: boolean
  prExerciseIds?: ReadonlySet<number>
  onDone?: (result: DeliveryResult | 'copied') => void
  onClose: () => void
}) {
  const [includeNotes, setIncludeNotes] = useState(false)
  const [state, setState] = useState<State>({ status: 'waiting' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toggleId = useId()
  const titleId = useId()
  const descId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const urlRef = useRef<string | null>(null)
  const native = isNativeApp()
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    const opener = typeof document !== 'undefined' ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  const hasNotes = Boolean(session.notes?.trim()) || session.exercises.some(exercise => Boolean(exercise.notes?.trim()))
  const model = useMemo(
    () => buildSessionSnapshotModel(session, {
      units,
      includeNotes: includeNotes && hasNotes,
      prExerciseIds,
    }),
    [session, units, includeNotes, hasNotes, prExerciseIds],
  )
  const text = useMemo(() => sessionSnapshotText(model), [model])
  const fileName = useMemo(() => sessionSnapshotFileName(session), [session])
  const requestKey = useMemo<RenderKey>(() => ({ model, dark }), [model, dark])
  const current: DisplayState = state.status === 'waiting' || state.key !== requestKey
    ? { status: 'rendering' }
    : state

  useEffect(() => {
    let cancelled = false
    const theme = requestKey.dark ? SESSION_SNAPSHOT_THEMES.dark : SESSION_SNAPSHOT_THEMES.light
    renderSessionSnapshotImage(requestKey.model, theme)
      .then(image => {
        if (cancelled) return
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = URL.createObjectURL(image.blob)
        setState({ status: 'ready', key: requestKey, image, url: urlRef.current })
      })
      .catch((e: unknown) => {
        if (!cancelled) setState({ status: 'failed', key: requestKey, message: toErrorMessage(e, 'This device couldn’t make the image.') })
      })
    return () => { cancelled = true }
  }, [requestKey])

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  const deliver = async (how: 'share' | 'save') => {
    if (current.status !== 'ready') return
    setBusy(true)
    setError(null)
    try {
      const file = { fileName, mime: 'image/png', data: current.image.blob }
      const result = how === 'share' ? await shareFile(file, session.name) : await saveFile(file, session.name)
      if (result !== 'cancelled') onDone?.(result)
      else setBusy(false)
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not share the image. Please try again.'))
      setBusy(false)
    }
  }

  const sendText = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await shareText(text, session.name)
      if (result !== 'cancelled') onDone?.(result)
      else setBusy(false)
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Sharing isn’t available here.'))
      setBusy(false)
    }
  }

  const webShare = !native && canShareFiles({ fileName, mime: 'image/png', data: '' })
  const status = current.status
  const ready = status === 'ready'

  return (
    <dialog
      ref={dialogRef}
      className="strength-share-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={event => { event.preventDefault(); closeRef.current() }}
      onClick={event => { if (event.target === event.currentTarget) closeRef.current() }}
    >
      <div className="strength-share-dialog__inner">
        <h2 id={titleId} className="strength-share-dialog__title">Share workout</h2>
        <p id={descId} className="strength-share-dialog__desc">
          Made on this device; nothing is uploaded. No bodyweight, measurements or health data is included.
          {includeNotes && hasNotes ? ' Notes are included because you turned them on.' : ''}
        </p>

        {hasNotes && (
          <label className="strength-share-toggle" htmlFor={toggleId}>
            <input
              id={toggleId}
              type="checkbox"
              checked={includeNotes}
              disabled={status === 'rendering'}
              onChange={event => setIncludeNotes(event.target.checked)}
            />
            <span>Include session and exercise notes</span>
          </label>
        )}

        <div className="strength-share-preview" aria-busy={status === 'rendering'}>
          {current.status === 'ready' ? (
            <img src={current.url} alt={sessionSnapshotAlt(model)} />
          ) : current.status === 'failed' ? (
            <p role="alert" className="strength-share-note">
              {current.message} You can share the workout as text instead.
            </p>
          ) : (
            <p role="status" className="strength-share-note">Making the image…</p>
          )}
        </div>

        {error && <p role="alert" className="strength-error">{error}</p>}

        <div className="strength-share-dialog__foot">
          <button type="button" className="strength-secondary-btn" onClick={onClose}>Cancel</button>
          {status === 'failed' ? (
            <button type="button" className="strength-primary-btn" disabled={busy} onClick={() => void sendText()}>
              {busy ? 'Opening…' : 'Share as text'}
            </button>
          ) : native ? (
            <button type="button" className="strength-primary-btn" disabled={!ready || busy} onClick={() => void deliver('share')}>
              {busy ? 'Opening…' : 'Share or save'}
            </button>
          ) : (
            <>
              {webShare ? (
                <button type="button" className="strength-secondary-btn" disabled={!ready || busy} onClick={() => void deliver('share')}>
                  Share…
                </button>
              ) : null}
              <button type="button" className="strength-primary-btn" disabled={!ready || busy} onClick={() => void deliver('save')}>
                Download
              </button>
              {!ready ? (
                <button type="button" className="strength-secondary-btn" disabled={busy} onClick={() => void sendText()}>
                  Share as text
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
