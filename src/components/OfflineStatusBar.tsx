import { useId } from 'react'
import { useOfflineStatus } from '../hooks/useOfflineStatus'
import Icon from './Icon'

/**
 * Compact, fixed status pill shown in the standard app and inside every mode.
 * It reports offline state, pending/failed queued changes, unpublished drafts
 * and a short "synced" confirmation after replay. Styled with standard app
 * variables and the shared mode --md-* variables.
 */
export default function OfflineStatusBar() {
  const { status, syncing, retry, justSynced } = useOfflineStatus()
  const titleId = useId()
  const pending = status.pending
  const failed = status.failed
  const drafts = status.drafts
  const draftFailed = drafts.filter(draft => draft.status === 'failed').length
  const hasProblem = !status.online || pending > 0 || failed > 0 || drafts.length > 0 || syncing
  const hasSyncFailure = failed > 0 || (status.online && pending > 0 && Boolean(status.lastError))

  if (!hasProblem && !justSynced) return null

  const parts: string[] = []
  if (!status.online) parts.push('Offline')
  if (pending > 0) {
    parts.push(syncing
      ? `Syncing ${pending} change${pending === 1 ? '' : 's'}…`
      : status.online
        ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync`
        : `${pending} change${pending === 1 ? '' : 's'} saved offline`)
  } else if (syncing) {
    parts.push('Syncing…')
  }
  if (failed > 0) parts.push(`${failed} change${failed === 1 ? '' : 's'} failed`)
  if (drafts.length > 0) {
    parts.push(draftFailed > 0
      ? `${draftFailed} draft${draftFailed === 1 ? '' : 's'} failed to publish`
      : `${drafts.length} draft${drafts.length === 1 ? '' : 's'} not published`)
  }
  if (parts.length === 0 && justSynced) parts.push('All changes synced')

  const tone = hasSyncFailure || draftFailed > 0 || (!status.online && parts.length > 0)
    ? 'warn'
    : justSynced && !hasProblem
      ? 'ok'
      : 'info'

  const detail = status.lastError
    ?? (drafts.find(draft => draft.error)?.error)
    ?? (drafts.length > 0 ? 'Open a draft in your exercise library to publish or discard it.' : undefined)

  return (
    <div
      className={`offline-status offline-status--${tone}`}
      role="status"
      aria-live="polite"
      aria-labelledby={titleId}
      title={detail}
    >
      <span className="offline-status__icon" aria-hidden="true">
        <Icon name={status.online ? 'refresh' : 'cloud-off'} size={16} />
      </span>
      <span id={titleId} className="offline-status__text">{parts.join(' · ')}</span>
      {hasSyncFailure && (
        <button
          type="button"
          className="offline-status__retry"
          onClick={() => void retry()}
          disabled={syncing}
          aria-label="Retry syncing offline changes"
        >
          {syncing ? 'Retrying…' : 'Retry sync'}
        </button>
      )}
    </div>
  )
}
