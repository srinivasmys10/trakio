import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toErrorMessage } from '../../../lib/errors'
import { isNativeApp } from '../../../lib/native/platform'
import { canShareFiles, saveFile, shareFile, shareText, type DeliveryResult } from '../../../lib/native/shareFile'
import type { RunActivity } from '../../../lib/running/activityRecord'
import { exportFileName } from '../../../lib/running/files/exportRun'
import type { ActivityStreamV1 } from '../../../lib/running/streamCodec'
import type { ProcessedTrack } from '../../../lib/running/trackTypes'
import { DetailDialog } from '../detail/RunDetailDialogs'
import { MAPS_ENABLED } from '../detail/mapConfig'
import { SNAPSHOT_THEMES } from './renderSnapshot'
import { renderSnapshotImage, type SnapshotImage } from './snapshotImage'
import { buildSnapshotModel, snapshotAlt, snapshotText } from './snapshotModel'
import './snapshot.css'

// ─── Share a run as an image (milestone M8, lazy chunk) ──────────────────────
// Preview first, with an "Include map and route" switch (on by default, with
// a privacy note), then the share sheet / Web Share / download. The image is
// made on the device and never uploaded. If it can't be made, the run can
// still be shared as text.

type RenderKey = {
  model: ReturnType<typeof buildSnapshotModel>
  dark: boolean
  online: boolean
  streamStatus: SnapshotStreamStatus
}

type State =
  | { status: 'waiting' }
  | { status: 'ready'; key: RenderKey; image: SnapshotImage; url: string }
  | { status: 'failed'; key: RenderKey; message: string }

type DisplayState = State | { status: 'rendering' }

export type SnapshotStreamStatus = 'loading' | 'ready' | 'none' | 'unavailable'

export default function SnapshotDialog({ activity, processed, stream, streamStatus, dark, online, onDone, onClose }: {
  activity: RunActivity
  processed: ProcessedTrack | null
  stream: ActivityStreamV1 | null
  streamStatus: SnapshotStreamStatus
  dark: boolean
  online: boolean
  onDone: (result: DeliveryResult | 'copied') => void
  onClose: () => void
}) {
  const canIncludeRoute = activity.hasRoute && processed !== null && processed.points.length >= 2
  const [includeRoute, setIncludeRoute] = useState(true)
  const [state, setState] = useState<State>({ status: 'waiting' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toggleId = useId()
  const urlRef = useRef<string | null>(null)
  const native = isNativeApp()

  const model = useMemo(
    () => buildSnapshotModel({ activity, processed, stream, includeRoute: includeRoute && canIncludeRoute }),
    [activity, processed, stream, includeRoute, canIncludeRoute],
  )
  const text = useMemo(() => snapshotText(model), [model])
  const fileName = exportFileName(activity, 'png')
  const requestKey = useMemo<RenderKey>(
    () => ({ model, dark, online, streamStatus }),
    [model, dark, online, streamStatus],
  )
  const current: DisplayState = streamStatus === 'loading'
    ? { status: 'waiting' }
    : state.status === 'waiting' || state.key !== requestKey
      ? { status: 'rendering' }
      : state

  useEffect(() => {
    const { model: requestModel, dark: isDark, online: isOnline, streamStatus: status } = requestKey
    if (status === 'loading') return
    let cancelled = false
    const theme = isDark ? SNAPSHOT_THEMES.dark : SNAPSHOT_THEMES.light
    const make = async (): Promise<SnapshotImage> => {
      try {
        return await renderSnapshotImage(requestModel, theme, { withMap: true, online: isOnline })
      } catch {
        // A map or memory problem: try once more without the map picture.
        return renderSnapshotImage(requestModel, theme, { withMap: false, online: false })
      }
    }
    make()
      .then((image) => {
        if (cancelled) return
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = URL.createObjectURL(image.blob)
        setState({ status: 'ready', key: requestKey, image, url: urlRef.current })
      })
      .catch((e) => {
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
      const result = how === 'share' ? await shareFile(file, activity.title) : await saveFile(file, activity.title)
      if (result !== 'cancelled') onDone(result)
      else setBusy(false)
    } catch (e) {
      setError(toErrorMessage(e, 'Could not share the image. Please try again.'))
      setBusy(false)
    }
  }

  const sendText = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await shareText(text, activity.title)
      if (result !== 'cancelled') onDone(result)
      else setBusy(false)
    } catch (e) {
      setError(toErrorMessage(e, 'Sharing isn’t available here.'))
      setBusy(false)
    }
  }

  const webShare = !native && canShareFiles({ fileName, mime: 'image/png', data: '' })
  const status = current.status
  const ready = current.status === 'ready'

  return (
    <DetailDialog
      title="Share run image"
      description={canIncludeRoute && includeRoute
        ? 'The image includes your route on a map, which can show where you live or work.'
        : 'Made on this device; nothing is uploaded.'}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
          {status === 'failed' ? (
            <button type="button" className="rd-btn" disabled={busy} onClick={() => { void sendText() }}>Share as text</button>
          ) : native ? (
            <button type="button" className="rd-btn" disabled={!ready || busy} onClick={() => { void deliver('share') }}>{busy ? 'Opening…' : 'Share or save'}</button>
          ) : (
            <>
              {webShare ? <button type="button" className="rd-btn rd-btn--ghost" disabled={!ready || busy} onClick={() => { void deliver('share') }}>Share…</button> : null}
              <button type="button" className="rd-btn" disabled={!ready || busy} onClick={() => { void deliver('save') }}>Download</button>
            </>
          )}
        </>
      )}
    >
      {canIncludeRoute ? (
        <label className="snap-toggle" htmlFor={toggleId}>
          <input id={toggleId} type="checkbox" checked={includeRoute} disabled={status === 'rendering'} onChange={e => setIncludeRoute(e.target.checked)} />
          <span>Include map and route</span>
        </label>
      ) : null}
      {streamStatus === 'unavailable' ? (
        <p className="rd-note">The route and charts aren’t on this device yet, so the image shows the summary and splits.</p>
      ) : null}
      <div className="snap-preview" aria-busy={status === 'rendering' || status === 'waiting'}>
        {current.status === 'ready' ? (
          <img src={current.url} alt={snapshotAlt(model)} />
        ) : current.status === 'failed' ? (
          <p role="alert" className="rd-note">{current.message} You can share the run as text instead.</p>
        ) : (
          <p role="status" className="rd-note">{status === 'waiting' ? 'Loading the run’s data…' : 'Making the image…'}</p>
        )}
      </div>
      {current.status === 'ready' && current.image.mapFallback && includeRoute ? (
        <p className="rd-note" role="status">
          {online && MAPS_ENABLED ? 'The map couldn’t be loaded, so the image shows the route only.' : 'Offline: the image shows the route without a map.'}
        </p>
      ) : null}
      {error ? <p role="alert" className="rd-form__error">{error}</p> : null}
    </DetailDialog>
  )
}
