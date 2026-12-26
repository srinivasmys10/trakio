import { useEffect, useId, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  DOW_LABELS, formatDayMonth, formatWeekRange, parseISO, weekdayIndex,
} from '../../lib/dates'
import type { RunEntry } from './history'
import Icon from '../../components/Icon'
import {
  formatDuration, formatKm, formatPaceShort, percentChange, statsActivityLabel, weekDetail,
  type ActivityTotals, type StatsActivity, type StatsRange, type WeekActivity, type WeekDetail,
} from './stats'

// ─── Week detail dialog ───────────────────────────────────────────────────────
// Opened by the Progress "Details" button or by selecting a bar in the weekly
// graph. Native <dialog> handles focus trapping, Escape and the Android back
// button; focus returns to whatever opened it.

interface WeekDetailDialogProps {
  weekStart: string
  /** Every week currently shown in the chart, for previous/next navigation. */
  weekStarts: readonly string[]
  history: readonly RunEntry[]
  today: string
  range: StatsRange
  activity: StatsActivity
  onWeekChange: (weekStart: string) => void
  onClose: () => void
}

function summaryForEntry(entry: WeekActivity): string {
  const parts: string[] = []
  if (entry.distanceM) parts.push(formatKm(entry.distanceM))
  if (entry.durationS) parts.push(formatDuration(entry.durationS))
  if (entry.paceSPerKm !== null) parts.push(formatPaceShort(entry.paceSPerKm))
  return parts.join(' · ') || 'Completed'
}

function trendText(detail: WeekDetail): string {
  if (detail.totals.activities === 0) return 'No activity logged this week.'
  if (detail.previousWeekM <= 0) {
    return detail.totals.distanceM > 0 ? 'No distance logged the week before.' : 'No distance logged yet.'
  }
  const change = detail.weekChangeM
  if (change === 0) return 'Same distance as the previous week.'
  const percent = percentChange(detail.totals.distanceM, detail.previousWeekM)
  const amount = `${change > 0 ? '+' : '−'}${formatKm(Math.abs(change))} vs the previous week`
  if (percent === null) return amount
  return `${amount} (${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}%)`
}

function totalsLine(totals: ActivityTotals): string {
  const parts = [`${totals.activities} ${statsActivityLabel('all', totals.activities)}`, formatKm(totals.distanceM)]
  if (totals.durationS > 0) parts.push(formatDuration(totals.durationS))
  if (totals.paceSPerKm !== null) parts.push(formatPaceShort(totals.paceSPerKm))
  return parts.join(' · ')
}

export default function WeekDetailDialog({
  weekStart, weekStarts, history, today, range, activity, onWeekChange, onClose,
}: WeekDetailDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const detail = useMemo(
    () => weekDetail(history, today, weekStart, range, activity),
    [history, today, weekStart, range, activity],
  )

  useEffect(() => {
    const dialog = ref.current
    const opener = typeof document !== 'undefined' ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  const index = weekStarts.indexOf(weekStart)
  const prevStart = index > 0 ? weekStarts[index - 1] : null
  const nextStart = index >= 0 && index < weekStarts.length - 1 ? weekStarts[index + 1] : null

  const breakdown = (['run', 'walk'] as const)
    .filter(type => activity === 'all' || activity === type)
    .map(type => ({ type, totals: detail.byActivity[type] }))
    .filter(row => row.totals.activities > 0)

  const heroParts = [`${detail.totals.activities} ${statsActivityLabel(activity, detail.totals.activities)}`]
  if (detail.totals.durationS > 0) heroParts.push(formatDuration(detail.totals.durationS))
  if (detail.totals.paceSPerKm !== null) heroParts.push(formatPaceShort(detail.totals.paceSPerKm))

  return (
    <dialog
      ref={ref}
      className="rs-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="rs-dialog__inner">
        <header className="rs-dialog__head">
          <div>
            <h2 id={titleId} className="rs-dialog__title">Week of {formatDayMonth(weekStart)}</h2>
            <p className="rs-dialog__range">
              {formatWeekRange(weekStart)}
              {detail.isCurrentWeek ? <span className="rs-dialog__now">This week</span> : null}
            </p>
          </div>
          <button
            type="button"
            className="rs-icon-btn"
            aria-label="Close week details"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </header>

        {weekStarts.length > 1 ? (
          <nav className="rs-weeknav" aria-label="Choose week">
            <button
              type="button"
              aria-label="Previous week"
              disabled={!prevStart}
              onClick={() => { if (prevStart) onWeekChange(prevStart) }}
            >
              <Icon name="arrow-left" size={16} />
            </button>
            <span>{index >= 0 ? `Week ${index + 1} of ${weekStarts.length}` : ''}</span>
            <button
              type="button"
              aria-label="Next week"
              disabled={!nextStart}
              onClick={() => { if (nextStart) onWeekChange(nextStart) }}
            >
              <Icon name="arrow-right" size={16} />
            </button>
          </nav>
        ) : null}

        <div className="rs-dialog__hero">
          <div className="rs-dialog__big">{formatKm(detail.totals.distanceM)}</div>
          <div className="rs-dialog__hero-meta">
            {heroParts.join(' · ')}
            {detail.totals.activities > 0 && detail.totals.distanceM === 0 ? ' · no distance logged' : ''}
          </div>
          <div className={['rs-dialog__trend', detail.weekChangeM < 0 && detail.totals.activities > 0 ? 'is-down' : ''].filter(Boolean).join(' ')}>
            {trendText(detail)}
          </div>
        </div>

        <dl className="rs-dialog__stats">
          <div>
            <dt>Previous week</dt>
            <dd>{formatKm(detail.previousWeekM)}</dd>
          </div>
          <div>
            <dt>Weekly average</dt>
            <dd>{formatKm(detail.rangeAvgM)}</dd>
          </div>
          <div>
            <dt>Active days</dt>
            <dd>{detail.activeDays}<span> / 7</span></dd>
          </div>
          <div>
            <dt>Longest</dt>
            <dd>{detail.longest?.distanceM ? formatKm(detail.longest.distanceM) : '—'}</dd>
            {detail.longest ? <small>{detail.longest.title}</small> : null}
          </div>
        </dl>

        {breakdown.length > 0 ? (
          <section className="rs-dialog__section" aria-label="Breakdown by activity">
            <h3 className="rs-dialog__h3">By activity</h3>
            <ul className="rs-breakdown">
              {breakdown.map(({ type, totals }) => (
                <li key={type} className="rs-breakdown__row">
                  <span className={`rs-key rs-key--${type}`} aria-hidden="true" />
                  <span className="rs-breakdown__name">{type === 'walk' ? 'Walks' : 'Runs'}</span>
                  <span className="rs-breakdown__value">{totalsLine(totals)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="rs-dialog__section" aria-label="Activities this week">
          <h3 className="rs-dialog__h3">
            {detail.entries.length > 0
              ? `${detail.entries.length} ${statsActivityLabel(activity, detail.entries.length)}`
              : 'Activities'}
          </h3>
          {detail.entries.length === 0 ? (
            <p className="rs-dialog__empty">
              No {statsActivityLabel(activity)} logged this week. Try another week or switch the activity filter.
            </p>
          ) : (
            <ul className="rs-act-list">
              {detail.entries.map(entry => (
                <li key={entry.key} className="rs-act">
                  <span className="rs-act__when">
                    <b>{DOW_LABELS[weekdayIndex(parseISO(entry.date))]}</b>
                    <small>{formatDayMonth(entry.date)}</small>
                  </span>
                  <span className="rs-act__main">
                    <span className="rs-act__title">
                      {entry.title}
                      <span className={`rs-chip rs-chip--${entry.activityType}`}>
                        {entry.activityType === 'walk' ? 'Walk' : 'Run'}
                      </span>
                    </span>
                    <span className="rs-act__meta">{summaryForEntry(entry)}</span>
                    {entry.notes ? <span className="rs-act__notes">{entry.notes}</span> : null}
                  </span>
                  {entry.detailPath ? (
                    <Link
                      to={entry.detailPath}
                      className="rs-act__link"
                      aria-label={`Open ${entry.title} on ${formatDayMonth(entry.date)}`}
                    >
                      <Icon name="chevron-right" size={16} />
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="rs-dialog__foot">
          <button type="button" className="rs-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </dialog>
  )
}
