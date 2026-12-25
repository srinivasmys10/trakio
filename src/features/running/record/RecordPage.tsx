import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import { useToast } from '../../../components/toastContext'
import { toErrorMessage } from '../../../lib/errors'
import { saveRunActivity } from '../../../lib/runActivities'
import { defaultRunTitle } from '../../../lib/running/activityRecord'
import { buildRecordedRun, canSaveRecording } from '../../../lib/running/recordedRun'
import { clearSavedRecording, loadSavedRecording, type SavedRecording } from '../../../lib/offline/recordingStore'
import { loadRunning } from '../runningStore'
import { DetailDialog } from '../detail/RunDetailDialogs'
import { recordingBlocker } from './browserDeps'
import { recordingProblem } from './recordModel'
import { useRecorder } from './recorderStore'
import RecordView from './RecordView'
import '../detail/runDetail.css'
import './record.css'

// ─── /record — record a run in the browser, screen on (milestone M4) ────────

export default function RecordPage() {
  const { user } = useAuth()
  const owner = user?.id ?? 'signed-out'
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const { recorder, snapshot } = useRecorder(owner)
  const blocker = useMemo(() => recordingBlocker(), [])

  const [saved, setSaved] = useState<SavedRecording | null | 'checking'>(() => (recorder.getSnapshot().phase === 'idle' ? 'checking' : null))
  const [dialog, setDialog] = useState<'finish' | 'discard' | 'discardSaved' | null>(null)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [rpe, setRpe] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nowWall] = useState(() => Date.now())

  // On arrival: offer an unfinished run if there is one, otherwise warm up GPS.
  useEffect(() => {
    let cancelled = false
    if (recorder.getSnapshot().phase === 'idle') {
      void loadSavedRecording(owner).then((found) => {
        if (cancelled) return
        setSaved(found)
        if (!found && !blocker) recorder.warmUp()
      }).catch(() => {
        if (cancelled) return
        setSaved(null)
        if (!blocker) recorder.warmUp()
      })
    }
    return () => {
      cancelled = true
      // Leaving before Start: turn GPS off. A started recording keeps going.
      recorder.stopWarmUp()
    }
  }, [owner, recorder, blocker])

  useEffect(() => {
    const previous = document.title
    document.title = 'Record a run — Trakio'
    return () => { document.title = previous }
  }, [])

  const problem = recordingProblem(blocker, snapshot.locationError, snapshot.approximate)
  const result = snapshot.result

  const goBack = () => {
    if (location.key !== 'default') navigate(-1)
    else navigate('/running?tab=runs', { replace: true })
  }

  const start = () => {
    if (!recorder.start()) {
      toast({ title: 'Can’t start recording', description: 'Check that precise location is allowed for this site.', tone: 'error' })
    }
  }

  const save = async () => {
    if (!result) return
    const built = buildRecordedRun(result, { title: title.trim() ? title : undefined, notes, rpe: rpe === '' ? null : Number(rpe) })
    if (!built.ok) {
      setError(built.reason)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const activity = await saveRunActivity({ activity: built.activity, stream: built.stream })
      await recorder.complete()
      void loadRunning(owner, true)
      toast({ title: 'Run saved', description: activity.title, tone: 'success' })
      navigate(`/runs/${encodeURIComponent(activity.id)}`, { replace: true })
    } catch (e) {
      setError(toErrorMessage(e, 'Could not save the run. It is still kept on this device.'))
      setSaving(false)
    }
  }

  const discard = () => {
    setDialog(null)
    void recorder.discard().then(() => {
      toast({ title: 'Run discarded', tone: 'info' })
      goBack()
    })
  }

  const discardSaved = () => {
    setDialog(null)
    void clearSavedRecording(owner).then(() => {
      setSaved(null)
      if (!blocker) recorder.warmUp()
    })
  }

  const recover = (resume: boolean) => {
    if (saved === null || saved === 'checking') return
    if (resume && problem) {
      toast({ title: 'Can’t resume recording here', description: problem.body, tone: 'error' })
      return
    }
    recorder.restore(saved, { resume })
    setSaved(null)
  }

  return (
    <>
      <RecordView
        snapshot={snapshot}
        problem={problem}
        saved={saved}
        nowWall={nowWall}
        review={{
          title, notes, rpe, saving, error,
          defaultTitle: result ? defaultRunTitle(result.startedAtWall, result.timezone) : 'Run',
          canSave: result ? canSaveRecording(result) : false,
          onTitle: setTitle, onNotes: setNotes, onRpe: setRpe, onSave: () => { void save() },
        }}
        onBack={goBack}
        onStart={start}
        onAutoPause={recorder.setAutoPause}
        onPause={recorder.pause}
        onResume={recorder.resume}
        onFinish={() => setDialog('finish')}
        onDiscard={() => setDialog('discard')}
        onRecover={recover}
        onDiscardSaved={() => setDialog('discardSaved')}
      />
      {dialog === 'finish' ? (
        <DetailDialog
          title="Finish this run?"
          description="You’ll see a summary and can add a title and notes before saving."
          onClose={() => setDialog(null)}
          footer={(
            <>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={() => setDialog(null)}>Keep going</button>
              <button type="button" className="rd-btn" onClick={() => { setDialog(null); recorder.finish() }}>Finish</button>
            </>
          )}
        />
      ) : null}
      {dialog === 'discard' || dialog === 'discardSaved' ? (
        <DetailDialog
          title="Discard this run?"
          description="The recording will be deleted from this device and can’t be recovered."
          onClose={() => setDialog(null)}
          footer={(
            <>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={() => setDialog(null)}>Cancel</button>
              <button type="button" className="rd-btn rd-btn--danger" onClick={dialog === 'discard' ? discard : discardSaved}>Discard</button>
            </>
          )}
        />
      ) : null}
    </>
  )
}
