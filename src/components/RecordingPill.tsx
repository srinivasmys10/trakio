import { useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useModeRecordPath } from '../features/running/modeQuery'
import { getRecordingStatus, subscribeRecordingStatus } from '../lib/running/recordingStatus'
import Icon from './Icon'

/** Shown anywhere in the app (except the recorder itself) while a run is recording. */
export default function RecordingPill() {
  const status = useSyncExternalStore(subscribeRecordingStatus, getRecordingStatus, getRecordingStatus)
  const recordPath = useModeRecordPath()
  if (!status.active || recordPath.split('?')[0] === '/record') return null
  return (
    <Link to={recordPath} className="rec-pill" aria-label={status.paused ? 'Run paused. Return to the recorder' : 'Run recording. Return to the recorder'}>
      <span className="rec-pill__dot" aria-hidden="true" />
      <Icon name={status.paused ? 'pause' : 'record'} size={16} />
      {status.paused ? 'Run paused' : 'Recording'} · Return
    </Link>
  )
}
