import { useEffect, useId, useRef, useState } from 'react'
import { toErrorMessage } from '../../../lib/errors'
import { canShareFiles, saveFile, shareFile, type DeliveryResult } from '../../../lib/native/shareFile'
import { isNativeApp } from '../../../lib/native/platform'
import type { RunActivity } from '../../../lib/running/activityRecord'
import { EXPORT_MIME, exportRun, type ExportFormat } from '../../../lib/running/files/exportRun'
import type { ActivityStreamV1 } from '../../../lib/running/streamCodec'
import { DetailDialog } from './RunDetailDialogs'
import { defaultExportFormat, exportOptions, resolveExportFormat, type StreamStatus } from './exportModel'

// ─── Export a run as TCX or GPX (milestone M7) ───────────────────────────────
// The file is generated on the device from the saved activity and its stream;
// nothing is uploaded.

export default function ExportRunDialog({ activity, stream, streamStatus, onDone, onClose }: {
  activity: RunActivity
  stream: ActivityStreamV1 | null
  streamStatus: StreamStatus
  onDone: (result: DeliveryResult, fileName: string) => void
  onClose: () => void
}) {
  const options = exportOptions(activity, streamStatus)
  const [format, setFormat] = useState<ExportFormat | null>(() => defaultExportFormat(options))
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const name = useId()
  const native = isNativeApp()
  const activeFormat = resolveExportFormat(format, options)
  const chosen = options.find(o => o.format === activeFormat && o.enabled) ?? null
  const webShare = !native && chosen !== null && canShareFiles({ fileName: `run.${chosen.format}`, mime: EXPORT_MIME[chosen.format], data: '' })

  useEffect(() => {
    if (format !== activeFormat) setFormat(activeFormat)
  }, [format, activeFormat])

  const run = async (deliver: typeof saveFile) => {
    if (!chosen || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const file = exportRun(activity, stream, chosen.format)
      const result = await deliver({ fileName: file.fileName, mime: file.mime, data: file.text }, activity.title)
      if (result === 'cancelled') return
      onDone(result, file.fileName)
    } catch (e) {
      setError(toErrorMessage(e, 'Could not create the file. Please try again.'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <DetailDialog
      title="Export run"
      description={activity.hasRoute ? 'The file includes your exact route, so it can show where you live or work.' : undefined}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={onClose}>Cancel</button>
          {webShare ? (
            <button type="button" className="rd-btn rd-btn--ghost" disabled={busy} onClick={() => { void run(shareFile) }}>Share…</button>
          ) : null}
          <button type="button" className="rd-btn" disabled={busy || chosen === null} onClick={() => { void run(saveFile) }}>
            {busy ? 'Preparing…' : native ? 'Share or save' : 'Download'}
          </button>
        </>
      )}
    >
      <fieldset className="rd-choice">
        <legend className="rd-sr-only">File format</legend>
        {options.map(o => (
          <label key={o.format} className={`rd-choice__item${o.enabled ? '' : ' rd-choice__item--disabled'}`}>
            <input
              type="radio"
              name={name}
              value={o.format}
              checked={activeFormat === o.format}
              disabled={!o.enabled || busy}
              onChange={() => setFormat(o.format)}
            />
            <span>
              <strong>{o.label}</strong>
              <small>{o.reason ?? o.description}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {error ? <p role="alert" className="rd-form__error">{error}</p> : null}
    </DetailDialog>
  )
}
