import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import { useToast } from '../../../components/toastContext'
import { toErrorMessage } from '../../../lib/errors'
import { saveRunActivity } from '../../../lib/runActivities'
import { defaultActivityTitle, deviceTimezone, type ActivityType } from '../../../lib/running/activityRecord'
import { buildRecordedRun, canSaveRecording } from '../../../lib/running/recordedRun'
import { loadSavedRecording, type SavedRecording } from '../../../lib/offline/recordingStore'
import { notifyHealthSync } from '../../../lib/native/healthConnect'
import { TrakioRunRecorder, hasNativeRecorder, nativeRecorderPlatform, type NativeRecorderStatus } from '../../../lib/native/runRecorder'
import { loadRunning } from '../runningStore'
import { DetailDialog } from '../detail/RunDetailDialogs'
import { recordingBlocker } from './browserDeps'
import { androidPermissionProblem, recordingProblem, type Problem } from './recordModel'
import { batteryWarning } from './oemGuidance'
import { connectWebHeartRate, hasWebBluetooth, type HeartRateConnection } from '../../../lib/running/heartRateStrap'
import { adoptNativeSensors, clearSavedRun, useRecorder } from './recorderStore'
import { findNativeRecording, mergeNativeRecording } from './androidDeps'
import RecordView from './RecordView'
import { ModeThemeScope } from '../modeTheme'
import { useRequestedMode, withModeQuery } from '../modeQuery'
import { useTheme } from '../../../hooks/useTheme'
import { MODE_THEMES } from '../../../modes/modeThemes'
import '../detail/runDetail.css'
import './record.css'

// ─── /record — record a run in the browser, screen on (milestone M4) ────────

// Keep a Web Bluetooth strap connected across in-app navigation while recording.
let sharedWebStrap: { owner: string; recorder: ReturnType<typeof useRecorder>['recorder']; connection: HeartRateConnection } | null = null

export default function RecordPage() {
  const { user } = useAuth()
  const owner = user?.id ?? 'signed-out'
  const navigate = useNavigate()
  const location = useLocation()
  const requestedMode = useRequestedMode()
  const { theme } = useTheme()
  const mapDark = (requestedMode ? MODE_THEMES[requestedMode].scheme ?? theme : theme) === 'dark'
  const toast = useToast()
  const { recorder, snapshot } = useRecorder(owner)
  const native = useMemo(() => hasNativeRecorder(), [])
  const blocker = useMemo(() => (native ? null : recordingBlocker()), [native])
  const [nativeStatus, setNativeStatus] = useState<NativeRecorderStatus | null>(null)

  const [saved, setSaved] = useState<SavedRecording | null | 'checking'>(() => (recorder.getSnapshot().phase === 'idle' ? 'checking' : null))
  const [dialog, setDialog] = useState<'finish' | 'discard' | 'discardSaved' | null>(null)
  const [activityType, setActivityType] = useState<ActivityType>('run')
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [rpe, setRpe] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nowWall, setNowWall] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowWall(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])

  // M13: Bluetooth heart-rate strap. Web Bluetooth in browsers; the native client on Android.
  const sharedForThisRecorder = sharedWebStrap?.owner === owner && sharedWebStrap.recorder === recorder ? sharedWebStrap : null
  const [strap, setStrap] = useState<{ connected: string | null; busy: boolean; error: string | null }>(() => ({
    connected: sharedForThisRecorder ? sharedForThisRecorder.connection.name : null, busy: false, error: null,
  }))
  const webStrap = useRef<HeartRateConnection | null>(sharedForThisRecorder ? sharedForThisRecorder.connection : null)
  const strapAvailable = native ? typeof TrakioRunRecorder.connectHeartRate === 'function' && nativeRecorderPlatform() === 'android' : hasWebBluetooth()
  useEffect(() => {
    // Leaving the page keeps the web strap connected (the recorder lives in the store);
    // only an account change or a new recorder disconnects it.
    if (sharedWebStrap && (sharedWebStrap.owner !== owner || sharedWebStrap.recorder !== recorder)) {
      sharedWebStrap.connection.disconnect()
      sharedWebStrap = null
      webStrap.current = null
      setStrap({ connected: null, busy: false, error: null })
    }
  }, [owner, recorder])
  const connectStrap = async () => {
    setStrap({ connected: null, busy: true, error: null })
    try {
      if (native && TrakioRunRecorder.scanHeartRate && TrakioRunRecorder.connectHeartRate) {
        const { devices } = await TrakioRunRecorder.scanHeartRate({ timeoutMs: 8000 })
        if (devices.length === 0) throw new Error('No heart-rate strap found. Wear it (it wakes up on skin contact) and try again.')
        if (devices.length > 1) {
          devices.sort((a, b) => Number(/strap|hr|polar|garmin|wahoo|coospo/i.test(b.name)) - Number(/strap|hr|polar|garmin|wahoo|coospo/i.test(a.name)))
        }
        const { name } = await TrakioRunRecorder.connectHeartRate({ id: devices[0].id })
        setStrap({ connected: name, busy: false, error: null })
      } else {
        const connection = await connectWebHeartRate(
          bpm => recorder.addHeartRate(bpm),
          () => {
            if (sharedWebStrap?.connection === connection) sharedWebStrap = null
            setStrap({ connected: null, busy: false, error: 'The heart-rate strap disconnected.' })
          },
        )
        webStrap.current = connection
        sharedWebStrap = { owner, recorder, connection }
        setStrap({ connected: connection.name, busy: false, error: null })
      }
    } catch (e) {
      const cancelled = e instanceof DOMException && e.name === 'NotFoundError'
      setStrap({ connected: null, busy: false, error: cancelled ? null : toErrorMessage(e, 'Couldn’t connect the strap.') })
    }
  }
  const disconnectStrap = () => {
    webStrap.current?.disconnect()
    webStrap.current = null
    if (sharedWebStrap?.owner === owner) sharedWebStrap = null
    if (native) void TrakioRunRecorder.disconnectHeartRate?.().catch(() => undefined)
    setStrap({ connected: null, busy: false, error: null })
  }

  // On arrival: reattach to a native recording that is still running, offer an
  // unfinished run if there is one, otherwise warm up GPS.
  useEffect(() => {
    let cancelled = false
    const idle = recorder.getSnapshot().phase === 'idle'
    const arrive = async () => {
      const local = await loadSavedRecording(owner).catch(() => null)
      if (!native) {
        if (cancelled) return
        setSaved(local)
        if (!local && !blocker) recorder.warmUp()
        return
      }
      const status = await TrakioRunRecorder.getStatus().catch(() => null)
      const found = status ? await findNativeRecording(TrakioRunRecorder, status).catch(() => null) : null
      if (cancelled) return
      setNativeStatus(status)
      setNowWall(Date.now())
      // Feed the barometer samples from the native session file into the recorder
      // before restoring, for both reattach and later recovery.
      if (found) adoptNativeSensors(owner, found)
      const merged = found ? mergeNativeRecording(local, found, { ownerId: owner, timezone: deviceTimezone(), nowWall: Date.now() }) : local
      if (found?.running && merged) {
        // The service kept recording while the app was closed: carry straight on.
        recorder.restore(merged, { resume: true })
        setSaved(null)
        return
      }
      setSaved(merged)
      if (!merged && status && !androidPermissionProblem(status)) recorder.warmUp()
    }
    if (idle) void arrive()
    return () => {
      cancelled = true
      // Leaving before Start: turn GPS off. A started recording keeps going.
      recorder.stopWarmUp()
    }
  }, [owner, recorder, blocker, native])

  // Android: back from system settings, re-check permissions and warm up if now allowed.
  useEffect(() => {
    if (!native) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void TrakioRunRecorder.getStatus().then((status) => {
        setNativeStatus(status)
        const snap = recorder.getSnapshot()
        if (snap.phase === 'idle' && saved === null && !androidPermissionProblem(status)) recorder.warmUp()
      }).catch(() => undefined)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [native, recorder, saved])

  useEffect(() => {
    const previous = document.title
    document.title = 'Record a run or walk — Trakio'
    return () => { document.title = previous }
  }, [])

  const problem: Problem | null = (native ? androidPermissionProblem(nativeStatus) : null)
    ?? recordingProblem(blocker, snapshot.locationError, snapshot.approximate)
  const result = snapshot.result

  const goBack = () => {
    if (location.key !== 'default') navigate(-1)
    else navigate('/running?tab=runs', { replace: true })
  }

  const problemAction = (kind: NonNullable<Problem['action']>['kind']) => {
    if (kind === 'openSettings') {
      void TrakioRunRecorder.openAppSettings().catch(() => undefined)
      return
    }
    void TrakioRunRecorder.requestLocation().then((status) => {
      setNativeStatus(status)
      if (!androidPermissionProblem(status) && recorder.getSnapshot().phase === 'idle') recorder.warmUp()
    }).catch(() => undefined)
  }

  const start = async () => {
    if (native && nativeStatus && nativeStatus.notifications !== 'granted' && nativeStatus.notifications !== 'denied') {
      // Android 13+: ask once, in context, for the recording notification. Recording works either way.
      const next = await TrakioRunRecorder.requestNotifications().catch(() => nativeStatus)
      setNativeStatus(next)
    }
    if (!recorder.start({ activityType })) {
      toast({
        title: 'Can’t start recording',
        description: native
          ? 'Check that precise location is allowed for Trakio in system settings.'
          : 'Check that precise location is allowed for this site.',
        tone: 'error',
      })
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
      notifyHealthSync({ kind: 'saved', activityId: activity.id })
      void loadRunning(owner, true)
      toast({ title: `${activity.activityType === 'walk' ? 'Walk' : 'Run'} saved`, description: activity.title, tone: 'success' })
      navigate(withModeQuery(`/runs/${encodeURIComponent(activity.id)}`, requestedMode), { replace: true })
    } catch (e) {
      const noun = built.activity.activityType === 'walk' ? 'walk' : 'run'
      setError(toErrorMessage(e, `Could not save the ${noun}. It is still kept on this device.`))
      setSaving(false)
    }
  }

  const discard = () => {
    const noun = snapshot.activityType === 'walk' ? 'walk' : 'run'
    setDialog(null)
    void recorder.discard().then(() => {
      toast({ title: `${noun === 'walk' ? 'Walk' : 'Run'} discarded`, tone: 'info' })
      goBack()
    })
  }

  const discardSaved = () => {
    setDialog(null)
    const sessionId = saved !== null && saved !== 'checking' ? saved.meta.id : null
    void clearSavedRun(owner, sessionId).then(() => {
      setSaved(null)
      if (native ? !androidPermissionProblem(nativeStatus) : !blocker) recorder.warmUp()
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
    <ModeThemeScope mode={requestedMode}>
      <RecordView
        snapshot={snapshot}
        problem={problem}
        saved={saved}
        nowWall={nowWall}
        activityType={activityType}
        onActivityType={setActivityType}
        review={{
          title, notes, rpe, saving, error,
          defaultTitle: result ? defaultActivityTitle(result.startedAtWall, result.timezone, result.activityType) : (activityType === 'walk' ? 'Walk' : 'Run'),
          canSave: result ? canSaveRecording(result) : false,
          onTitle: setTitle, onNotes: setNotes, onRpe: setRpe, onSave: () => { void save() },
        }}
        onBack={goBack}
        onStart={() => { void start() }}
        onProblemAction={problemAction}
        onHelp={() => navigate('/help/recording')}
        mapDark={mapDark}
        heartRate={{ available: strapAvailable, ...strap, onConnect: () => { void connectStrap() }, onDisconnect: disconnectStrap }}
        android={native && nativeStatus ? {
          notificationsOff: nativeStatus.notifications !== 'granted',
          battery: batteryWarning(nativeStatus),
          onBattery: () => { void TrakioRunRecorder.openBatterySettings().catch(() => undefined) },
          onAppSettings: () => { void TrakioRunRecorder.openAppSettings().catch(() => undefined) },
          onDiagnostics: () => navigate('/diagnostics'),
        } : undefined}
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
          title={`Finish this ${snapshot.activityType === 'walk' ? 'walk' : 'run'}?`}
          description="You’ll see a summary and can add a title and notes before saving."
          onClose={() => setDialog(null)}
          footer={(
            <>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={() => setDialog(null)}>Keep going</button>
              <button type="button" className="rd-btn" onClick={() => { setDialog(null); void recorder.catchUp().finally(() => recorder.finish()) }}>Finish</button>
            </>
          )}
        />
      ) : null}
      {dialog === 'discard' || dialog === 'discardSaved' ? (
        <DetailDialog
          title={`Discard this ${
            dialog === 'discardSaved' && saved !== null && saved !== 'checking'
              ? (saved.meta.activityType === 'walk' ? 'walk' : 'run')
              : snapshot.activityType === 'walk' ? 'walk' : 'run'
          }?`}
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
    </ModeThemeScope>
  )
}
