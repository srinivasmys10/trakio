import { lazy, Suspense, useRef, useState, type CSSProperties } from 'react'
import { isNativeApp } from '../../../lib/native/platform'
import { IMPORT_ACCEPT } from '../../../lib/running/files/importAccept'
import Icon from '../../../components/Icon'

// ─── "Import file" on the Running page (milestone M7) ────────────────────────
// Pick a GPX, TCX or FIT file (or a .gz of one, as Strava's bulk export
// gives). Android uses the system file picker through the WebView, so no
// storage permission is needed; the picker isn't filtered there because
// Android drops extensions it doesn't know (all of these). The parser, the
// FIT decoder and the preview load only once a file is picked.

const ImportRunFlow = lazy(() => import('./ImportRunFlow'))

export default function ImportRunButton({ style, label = 'Import file' }: { style?: CSSProperties; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [key, setKey] = useState(0)

  const pick = () => input.current?.click()

  return (
    <>
      <button type="button" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, ...style }} onClick={pick} aria-haspopup="dialog"><Icon name="import" size={17} /> {label}</button>
      <input
        ref={input}
        type="file"
        accept={isNativeApp() ? undefined : IMPORT_ACCEPT}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null
          e.target.value = ''
          if (picked) {
            setFile(picked)
            setKey(k => k + 1)
          }
        }}
      />
      {file ? (
        <Suspense fallback={<p className="sr-only" role="status">Loading…</p>}>
          <ImportRunFlow
            key={key}
            file={file}
            onClose={() => setFile(null)}
            onChooseAnother={() => { setFile(null); pick() }}
          />
        </Suspense>
      ) : null}
    </>
  )
}
