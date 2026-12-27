import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import Icon from '../../../components/Icon'
import { toErrorMessage } from '../../../lib/errors'
import { isNativeApp } from '../../../lib/native/platform'
import { canShareFiles, saveFile, shareFile, type DeliveryResult, type OutgoingFile } from '../../../lib/native/shareFile'
import type { RunActivity } from '../../../lib/running/activityRecord'
import type { ProcessedTrack } from '../../../lib/running/trackTypes'
import type { Units } from '../../../lib/units'
import { DetailDialog } from '../detail/RunDetailDialogs'
import { MAPS_ENABLED } from '../detail/mapConfig'
import type { RouteReplay } from '../detail/routeReplay'
import type { MapCapture } from '../snapshot/mapCapture'
import {
  DEFAULT_REPLAY_CLIP_PARTS, REPLAY_CLIP_MAP_HEIGHT, REPLAY_CLIP_PART_OPTIONS, REPLAY_CLIP_WIDTH,
  buildReplayClipModel, formatReplayClipDuration, replayClipFileName,
  type ReplayClipPartId, type ReplayClipParts,
} from './replayClipModel'
import { readReplayClipParts, writeReplayClipParts } from './replayClipPrefs'
import {
  canRecordReplayClip, recordReplayClip, renderReplayClipStill, type ReplayClipRecording, type ReplayClipStill,
} from './replayClipRecorder'
import { clipTheme } from './replayClipRender'
import './replayShare.css'

// ─── Share the route replay as a 9:16 clip (lazy chunk) ───────────────────────
// Preview first: a still of the current replay frame is painted while the
// optional map capture loads (lazily; route-only diagram offline/no-WebGL).
// "Make clip" records the animated 1080×1920 clip at 30 fps with the replay
// speed, moving marker and chosen live stats, followed by an activity-summary
// end card when the route finishes, then offers the native / Web Share sheet
// or a download. The preview plays once and stops at the end (no looping).
// "Edit replay parts" chooses what appears in the clip and remembers it on
// this device. Recording uses MediaRecorder (MP4 where supported, WebM
// otherwise); without video recording (or if it fails) the still image is
// offered instead. Nothing is uploaded.

export interface ShareReplayDialogProps {
  activity: RunActivity
  processed: ProcessedTrack | null
  replay: RouteReplay | null
  /** Replay speed at the moment Share replay was pressed; sets the clip length. */
  speed: number
  /** Moving-timeline position, ms, for the still preview. */
  timeMs: number
  units: Units
  dark: boolean
  online: boolean
  onDone: (result: DeliveryResult) => void
  onClose: () => void
}

type Prepared =
  | { status: 'preparing' }
  | { status: 'ready'; map: MapCapture | null; still: ReplayClipStill; url: string }
  | { status: 'failed'; message: string }

interface Recorded {
  recording: ReplayClipRecording
  url: string
}

export default function ShareReplayDialog({
  activity, processed, replay, speed, timeMs, units, dark, online, onDone, onClose,
}: ShareReplayDialogProps) {
  const [parts, setParts] = useState<ReplayClipParts>(() => readReplayClipParts())
  const [editing, setEditing] = useState(false)
  const editPanelId = useId()
  const model = useMemo(
    () => buildReplayClipModel({ activity, processed, replay, units, dark, speed, parts }),
    [activity, processed, replay, units, dark, speed, parts],
  )
  const [prepared, setPrepared] = useState<Prepared>(() => (
    model ? { status: 'preparing' } : { status: 'failed', message: 'This run has no route replay to share.' }
  ))
  const [recorded, setRecorded] = useState<Recorded | null>(null)
  const [canRecord, setCanRecord] = useState<boolean | null>(null)
  const [recording, setRecording] = useState(false)
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [videoError, setVideoError] = useState<string | null>(null)
  const aliveRef = useRef(true)
  const urlsRef = useRef<string[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const mapCacheRef = useRef<{ key: string; map: MapCapture | null } | null>(null)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      abortRef.current?.abort()
      abortRef.current = null
      for (const url of urlsRef.current) URL.revokeObjectURL(url)
      urlsRef.current = []
    }
  }, [])

  useEffect(() => {
    setCanRecord(canRecordReplayClip())
  }, [])

  // Paint the still preview (and lazily capture the map) as soon as the dialog opens.
  useEffect(() => {
    if (!model) {
      setPrepared({ status: 'failed', message: 'This run has no route replay to share.' })
      return
    }
    let cancelled = false
    setPrepared(previous => (previous.status === 'ready' ? previous : { status: 'preparing' }))
    const run = async () => {
      let map: MapCapture | null = null
      const lines = model.route?.lines ?? []
      const wantMap = MAPS_ENABLED && online && lines.flat().length >= 2
      if (wantMap) {
        const mapKey = `${activity.id}:${model.dark}:${online}:${lines.length}`
        if (mapCacheRef.current?.key === mapKey) {
          map = mapCacheRef.current.map
        } else {
          try {
            const { captureRouteMap } = await import('../snapshot/mapCapture')
            map = await captureRouteMap({
              lines,
              width: REPLAY_CLIP_WIDTH,
              height: REPLAY_CLIP_MAP_HEIGHT,
              pixelRatio: Math.min(2, typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1),
              dark: model.dark,
              routeColor: clipTheme(model.dark).routeMuted,
              routeScale: 1.5,
              timeoutMs: 8000,
            })
          } catch {
            map = null
          }
          mapCacheRef.current = { key: mapKey, map }
        }
      }
      if (cancelled) return
      const still = await renderReplayClipStill({ model, timeMs, map })
      if (cancelled) return
      const url = URL.createObjectURL(still.blob)
      urlsRef.current.push(url)
      setPrepared({ status: 'ready', map, still, url })
    }
    void run().catch((e) => {
      if (!cancelled) {
        setPrepared({ status: 'failed', message: toErrorMessage(e, 'This device couldn’t make the replay clip.') })
      }
    })
    return () => { cancelled = true }
  }, [activity.id, model, online, timeMs])

  const makeVideo = useCallback(async () => {
    if (!model || prepared.status !== 'ready' || !canRecord || recording) return
    setRecording(true)
    setProgress(0)
    setError(null)
    setVideoError(null)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const result = await recordReplayClip({
        model,
        map: prepared.map,
        onProgress: (fraction) => {
          if (!aliveRef.current || controller.signal.aborted) return
          const rounded = Math.min(1, Math.round(fraction * 100) / 100)
          setProgress(previous => (previous === rounded ? previous : rounded))
        },
        signal: controller.signal,
      })
      if (!aliveRef.current || controller.signal.aborted) return
      const url = URL.createObjectURL(result.blob)
      urlsRef.current.push(url)
      setRecorded({ recording: result, url })
      setProgress(1)
    } catch (e) {
      if (controller.signal.aborted || !aliveRef.current) return
      const message = toErrorMessage(e, 'This device couldn’t record the video clip.')
      setVideoError(`${message} A still image of the replay is ready to share instead.`)
      setCanRecord(false)
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (aliveRef.current && !controller.signal.aborted) setRecording(false)
    }
  }, [model, prepared, canRecord, recording])

  const native = isNativeApp()
  let deliverable: OutgoingFile | null = null
  if (recorded) {
    deliverable = {
      fileName: replayClipFileName(activity, recorded.recording.extension),
      mime: recorded.recording.mime,
      data: recorded.recording.blob,
    }
  } else if (prepared.status === 'ready' && canRecord === false) {
    deliverable = {
      fileName: replayClipFileName(activity, 'png'),
      mime: 'image/png',
      data: prepared.still.blob,
    }
  }
  const webShare = deliverable !== null && !native && canShareFiles(deliverable)
  const stillOnly = recorded === null

  const deliver = async (how: 'share' | 'save') => {
    if (!deliverable || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = how === 'share' ? await shareFile(deliverable, activity.title) : await saveFile(deliverable, activity.title)
      if (result !== 'cancelled') onDone(result)
      else setBusy(false)
    } catch (e) {
      setError(toErrorMessage(e, 'Could not share the clip. Please try again.'))
      setBusy(false)
    }
  }

  const clearRecorded = () => {
    if (recorded) {
      URL.revokeObjectURL(recorded.url)
      urlsRef.current = urlsRef.current.filter(url => url !== recorded.url)
    }
    setRecorded(null)
    setVideoError(null)
    setError(null)
  }

  const updatePart = (id: ReplayClipPartId, shown: boolean) => {
    if (recording || busy) return
    setParts(previous => {
      const next = { ...previous, [id]: shown }
      writeReplayClipParts(next)
      return next
    })
    clearRecorded()
  }

  const resetParts = () => {
    if (recording || busy) return
    const next = { ...DEFAULT_REPLAY_CLIP_PARTS }
    setParts(next)
    writeReplayClipParts(next)
    clearRecorded()
  }

  const hiddenParts = REPLAY_CLIP_PART_OPTIONS.filter(option => !parts[option.id]).length
  const replayParts = REPLAY_CLIP_PART_OPTIONS.filter(option => option.group === 'replay')
  const summaryParts = REPLAY_CLIP_PART_OPTIONS.filter(option => option.group === 'summary')

  const percent = Math.round(progress * 100)
  const previewAlt = model
    ? `Replay clip preview for ${model.title}: portrait route map with the travelled progress, ${formatReplayClipDuration(model.replayDurationMs)} at ${model.speed}×${model.summaryDurationMs > 0 ? ' and an activity summary at the end' : ''}.`
    : 'Replay clip preview'
  const mapNote = prepared.status === 'ready' && !prepared.map && model?.route
    ? (!online
        ? 'Offline: the clip shows the route without a map.'
        : MAPS_ENABLED
          ? 'The map couldn’t be loaded, so the clip shows the route only.'
          : 'Maps are turned off, so the clip shows the route only.')
    : null

  let footer: React.ReactNode
  if (recording) {
    footer = (
      <>
        <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="rd-btn" disabled>Recording…</button>
      </>
    )
  } else if (!model || prepared.status === 'failed') {
    footer = <button type="button" className="rd-btn" onClick={onClose}>Close</button>
  } else if (prepared.status === 'preparing' || canRecord === null) {
    footer = (
      <>
        <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="rd-btn" disabled>Preparing…</button>
      </>
    )
  } else if (recorded) {
    footer = (
      <>
        <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose} disabled={busy}>Close</button>
        {native ? (
          <button type="button" className="rd-btn" disabled={busy} onClick={() => { void deliver('share') }}>
            {busy ? 'Opening…' : 'Share or save clip'}
          </button>
        ) : (
          <>
            {webShare ? (
              <button type="button" className="rd-btn rd-btn--ghost" disabled={busy} onClick={() => { void deliver('share') }}>
                Share clip…
              </button>
            ) : null}
            <button type="button" className="rd-btn" disabled={busy} onClick={() => { void deliver('save') }}>
              {busy ? 'Saving…' : 'Download clip'}
            </button>
          </>
        )}
      </>
    )
  } else if (canRecord) {
    footer = (
      <>
        <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Close</button>
        <button type="button" className="rd-btn" onClick={() => { void makeVideo() }}>
          <Icon name="record" size={17} />
          Make {formatReplayClipDuration(model.durationMs)} clip
        </button>
      </>
    )
  } else {
    footer = (
      <>
        <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose} disabled={busy}>Close</button>
        {native ? (
          <button type="button" className="rd-btn" disabled={busy} onClick={() => { void deliver('share') }}>
            {busy ? 'Opening…' : 'Share or save image'}
          </button>
        ) : (
          <>
            {webShare ? (
              <button type="button" className="rd-btn rd-btn--ghost" disabled={busy} onClick={() => { void deliver('share') }}>
                Share image…
              </button>
            ) : null}
            <button type="button" className="rd-btn" disabled={busy} onClick={() => { void deliver('save') }}>
              {busy ? 'Saving…' : 'Download image'}
            </button>
          </>
        )}
      </>
    )
  }

  return (
    <DetailDialog
      title="Share replay clip"
      description={model
        ? `A 9:16 portrait clip of ${model.title} at ${model.speed}× replay speed (${formatReplayClipDuration(model.replayDurationMs)})${model.summaryDurationMs > 0 ? ` with an activity summary at the end (${formatReplayClipDuration(model.durationMs)} total)` : ''}.`
        : 'A 9:16 portrait clip of the run’s route replay.'}
      onClose={onClose}
      footer={footer}
    >
      <div className="rclip-preview" aria-busy={prepared.status === 'preparing'}>
        {recorded ? (
          <video
            className="rclip-preview__media"
            src={recorded.url}
            controls
            muted
            playsInline
            preload="metadata"
            aria-label={previewAlt}
            onEnded={(event) => { event.currentTarget.pause() }}
          />
        ) : prepared.status === 'ready' ? (
          <img className="rclip-preview__media" src={prepared.url} alt={previewAlt} />
        ) : prepared.status === 'failed' ? (
          <p role="alert" className="rd-note">{prepared.message}</p>
        ) : (
          <p role="status" className="rd-note">Making the clip preview…</p>
        )}
      </div>

      {recording ? (
        <div className="rclip-progress">
          <div className="rclip-progress__head">
            <span role="status">Recording the clip…</span>
            <span>{percent}%</span>
          </div>
          <div
            className="rclip-progress__track"
            role="progressbar"
            aria-label="Recording replay clip"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
      ) : null}

      {model ? (
        <p className="rclip-meta">
          <span>1080 × 1920</span>
          <span aria-hidden="true">·</span>
          <span>30 fps</span>
          <span aria-hidden="true">·</span>
          <span>{formatReplayClipDuration(model.replayDurationMs)} at {model.speed}×</span>
          {model.summaryDurationMs > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{`+ ${formatReplayClipDuration(model.summaryDurationMs)} summary`}</span>
            </>
          ) : null}
          {recorded ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{recorded.recording.extension.toUpperCase()}</span>
            </>
          ) : null}
        </p>
      ) : null}

      {model ? (
        <div className="rclip-edit">
          <button
            type="button"
            className="rclip-edit__toggle"
            aria-expanded={editing}
            aria-controls={editPanelId}
            onClick={() => setEditing(open => !open)}
          >
            <Icon name="edit" size={17} />
            <span className="rclip-edit__toggle-label">Edit replay parts</span>
            <span className="rclip-edit__count">{hiddenParts === 0 ? 'All shown' : `${hiddenParts} hidden`}</span>
            <Icon name={editing ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
          {editing ? (
            <div id={editPanelId} className="rclip-edit__panel">
              <p className="rclip-edit__hint">Choose what appears in the replay clip. The route map always stays; changes update the preview and the next clip.</p>
              <fieldset className="rclip-edit__group" disabled={recording || busy}>
                <legend className="rclip-edit__legend">Replay and summary</legend>
                {replayParts.map(option => (
                  <label key={option.id} className="rclip-edit__option">
                    <input
                      type="checkbox"
                      name={`rclip-part-${option.id}`}
                      checked={parts[option.id]}
                      onChange={(event) => updatePart(option.id, event.target.checked)}
                    />
                    <span><b>{option.label}</b><small>{option.description}</small></span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="rclip-edit__group" disabled={recording || busy}>
                <legend className="rclip-edit__legend">End summary</legend>
                {summaryParts.map(option => (
                  <label key={option.id} className="rclip-edit__option">
                    <input
                      type="checkbox"
                      name={`rclip-part-${option.id}`}
                      checked={parts[option.id]}
                      onChange={(event) => updatePart(option.id, event.target.checked)}
                    />
                    <span><b>{option.label}</b><small>{option.description}</small></span>
                  </label>
                ))}
              </fieldset>
              <button
                type="button"
                className="rclip-edit__reset"
                disabled={recording || busy || hiddenParts === 0}
                onClick={resetParts}
              >
                Show all parts
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {mapNote ? <p className="rd-note rclip-note" role="status">{mapNote}</p> : null}
      {prepared.status === 'ready' && canRecord === false && !recorded ? (
        videoError
          ? <p className="rd-form__error rclip-note" role="alert">{videoError}</p>
          : <p className="rd-note rclip-note" role="status">Video recording isn’t available on this device, so this is a still image of the replay.</p>
      ) : null}
      {prepared.status === 'ready' && canRecord && stillOnly && !recording ? (
        <p className="rd-note rclip-note">The clip animates the full route from the start at {model?.speed}×{model?.summaryDurationMs ? ' and ends with an activity summary' : ''}; the preview above is the current frame.</p>
      ) : null}

      {error ? <p role="alert" className="rd-form__error rclip-note">{error}</p> : null}

      <p className="rclip-privacy">
        <Icon name="info" size={16} />
        <span>Made on this device and never uploaded. The clip shows your route, which can reveal where you live or work.</span>
      </p>
    </DetailDialog>
  )
}
