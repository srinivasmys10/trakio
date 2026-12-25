import { useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getRecordingStatus, subscribeRecordingStatus } from '../lib/running/recordingStatus'

/** Shown anywhere in the app (except the recorder itself) while a run is recording. */
export default function RecordingPill() {
  const status = useSyncExternalStore(subscribeRecordingStatus, getRecordingStatus, getRecordingStatus)
  const { pathname } = useLocation()
  if (!status.active || pathname === '/record') return null
  return (
    <Link to="/record" className="rec-pill" aria-label={status.paused ? 'Run paused. Return to the recorder' : 'Run recording. Return to the recorder'}>
      <span className="rec-pill__dot" aria-hidden="true" />
      {status.paused ? 'Run paused' : 'Recording'} · Return
    </Link>
  )
}
