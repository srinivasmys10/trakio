import { useId, useMemo, useState } from 'react'
import Icon from '../../components/Icon'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { formatDayMonth, formatWeekRange } from '../../lib/dates'
import { LS_KEYS, readString, writeString } from '../../lib/localStore'
import type { RunEntry } from './history'
import {
  STATS_ACTIVITIES, STATS_RANGES, axisLabels, formatDuration, formatKm, formatPaceShort, niceKmMax, paceRange,
  parseStatsActivity, parseStatsRange, percentChange, rangeLabel, runningStats, statsActivityLabel,
  type RunningStats, type StatsActivity, type StatsRange, type WeekStat,
} from './stats'
import { ON_TARGET_SHARE, comparePlan, type PlanComparison } from './planVsActual'
import WeekDetailDialog from './WeekDetailDialog'
import './runStats.css'

// ─── Running stats: weekly progress, activity filter and week details ────────
// Plain HTML/CSS bars and an SVG line with HTML dots, so text stays crisp at any
// width and nothing needs a chart library. Colours come from --rs-* variables:
// app tokens by default, and each mode remaps them to its --md-* palette.

interface RunStatsProps {
  history: readonly RunEntry[]
  today: string
  /** The active plan, if any; its weekly distance is drawn behind the bars. */
  plan?: MarathonPlanDefinition | null
  className?: string
}

function readRange(): StatsRange {
  return parseStatsRange(readString(LS_KEYS.runStatsRange))
}

function readActivity(): StatsActivity {
  return parseStatsActivity(readString(LS_KEYS.runStatsActivity))
}

function signedKm(distanceM: number): string {
  if (distanceM === 0) return 'same as last week'
  return `${distanceM > 0 ? '+' : '−'}${formatKm(Math.abs(distanceM))} vs last week`
}

function countPhrase(activity: StatsActivity, count: number): string {
  return `${count} ${statsActivityLabel(activity, count)}`
}

export default function RunStats({ history, today, plan = null, className }: RunStatsProps) {
  // Remembered per device, like the theme, so the same view shows in every mode.
  const [range, setRangeState] = useState<StatsRange>(readRange)
  const [activity, setActivityState] = useState<StatsActivity>(readActivity)
  const [detailWeek, setDetailWeek] = useState<string | null>(null)
  const stats = useMemo(() => runningStats(history, today, range, activity), [history, today, range, activity])
  const vsPlan = useMemo(
    () => (activity === 'walk' ? null : comparePlan(stats.weeks, plan, today)),
    [activity, plan, stats.weeks, today],
  )
  const id = useId()

  const setRange = (next: StatsRange) => {
    setRangeState(next)
    writeString(LS_KEYS.runStatsRange, String(next))
  }

  const setActivity = (next: StatsActivity) => {
    setActivityState(next)
    writeString(LS_KEYS.runStatsActivity, next)
  }

  if (history.length === 0) return null

  const hasActivity = stats.totals.runs > 0
  const weekStarts = stats.weeks.map(week => week.weekStart)
  const latestActiveWeek = [...stats.weeks].reverse().find(week => week.runs > 0)?.weekStart
    ?? stats.weeks[stats.weeks.length - 1]?.weekStart
  const hasDistance = stats.weeks.some(week => week.distanceM > 0)
  const hasPace = stats.weeks.some(week => week.paceSPerKm !== null)

  return (
    <section className={['rs', className].filter(Boolean).join(' ')} aria-labelledby={`${id}-title`}>
      <div className="rs-head">
        <div>
          <h2 id={`${id}-title`} className="rs-title">Progress</h2>
          <p className="rs-kicker">Weekly distance and pace, by activity.</p>
        </div>
        <button
          type="button"
          className="rs-details-btn"
          onClick={() => { if (latestActiveWeek) setDetailWeek(latestActiveWeek) }}
          disabled={!hasActivity || !latestActiveWeek}
        >
          Details
        </button>
      </div>

      <div className="rs-controls">
        <ActivityPicker id={id} activity={activity} onChange={setActivity} />
        <RangePicker id={id} range={range} onChange={setRange} />
      </div>

      {!hasActivity ? (
        <div className="rs-empty">
          <strong>No {statsActivityLabel(activity)} logged yet</strong>
          <p>You have other activity in your history. Switch the filter to see it.</p>
          <button type="button" className="rs-btn rs-btn--ghost" onClick={() => setActivity('all')}>
            Show all activity
          </button>
        </div>
      ) : (
        <>
          <p className="rs-summary rs-summary--range" aria-live="polite">
            <RangeSummary stats={stats} range={range} activity={activity} />
          </p>
          {vsPlan ? <PlanSummary vsPlan={vsPlan} /> : null}

          <dl className="rs-tiles">
            <div className="rs-tile rs-tile--hero">
              <dt>This week</dt>
              <dd>{formatKm(stats.thisWeek.distanceM)}</dd>
              <small>
                {vsPlan?.thisWeek && vsPlan.thisWeek.plannedM > 0
                  ? `of ${formatKm(vsPlan.thisWeek.plannedM)} planned · ${formatKm(vsPlan.thisWeek.dueM)} due so far`
                  : `${countPhrase(activity, stats.thisWeek.runs)} · ${signedKm(stats.weekChangeM)}`}
              </small>
            </div>
            <div className="rs-tile">
              <dt>4-week average</dt>
              <dd>{formatKm(stats.fourWeekAvgM)}</dd>
              <small>per week</small>
            </div>
            <div className="rs-tile">
              <dt>Week streak</dt>
              <dd>{stats.weekStreak}</dd>
              <small>
                {stats.weekStreak === 1 ? 'week' : 'weeks'} in a row with{' '}
                {activity === 'all' ? 'activity' : activity === 'run' ? 'a run' : 'a walk'}
              </small>
            </div>
            <div className="rs-tile">
              <dt>Average pace</dt>
              <dd>{formatPaceShort(stats.totals.paceSPerKm)}</dd>
              <small>{statsActivityLabel(activity)} with distance and time</small>
            </div>
            <div className="rs-tile">
              <dt>All time</dt>
              <dd>{formatKm(stats.totals.distanceM)}</dd>
              <small>
                {countPhrase(activity, stats.totals.runs)}
                {stats.totals.durationS > 0 ? ` · ${formatDuration(stats.totals.durationS)}` : ''}
              </small>
            </div>
            <div className="rs-tile">
              <dt>{activity === 'walk' ? 'Longest walk' : activity === 'run' ? 'Longest run' : 'Longest run or walk'}</dt>
              <dd>{stats.longest ? formatKm(stats.longest.distanceM) : '—'}</dd>
              <small>{stats.longest ? formatDayMonth(stats.longest.date) : 'log a distance'}</small>
            </div>
            {activity !== 'walk' ? (
              <div className="rs-tile">
                <dt>Best pace</dt>
                <dd>{stats.fastest ? formatPaceShort(stats.fastest.paceSPerKm) : '—'}</dd>
                <small>
                  {stats.fastest ? `${formatKm(stats.fastest.distanceM)} · ${formatDayMonth(stats.fastest.date)}` : 'runs of 1 km or more'}
                </small>
              </div>
            ) : null}
            <div className="rs-tile">
              <dt>Biggest week</dt>
              <dd>{stats.biggestWeek ? formatKm(stats.biggestWeek.distanceM) : '—'}</dd>
              <small>{stats.biggestWeek ? `from ${formatDayMonth(stats.biggestWeek.weekStart)}` : 'log a distance'}</small>
            </div>
          </dl>

          {hasDistance ? (
            <>
              <DistanceChart
                weeks={stats.weeks}
                vsPlan={vsPlan}
                activity={activity}
                onSelectWeek={setDetailWeek}
              />
              <p className="rs-chart__hint">Select a bar to open that week’s details.</p>
            </>
          ) : (
            <p className="rs-note">Add a distance when you log an activity to see weekly progress.</p>
          )}
          {hasPace ? (
            <PaceChart weeks={stats.weeks} activity={activity} />
          ) : (
            <p className="rs-note">Log distance and time together to see your pace trend.</p>
          )}

          <details className="rs-details">
            <summary>Show weekly numbers ({rangeLabel(range)})</summary>
            <div className="rs-table-wrap">
              <table className="rs-table">
                <caption className="sr-only">
                  Activities, distance, time and pace per week, newest first
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Week of</th><th scope="col">Activities</th><th scope="col">Distance</th>
                    {vsPlan ? <th scope="col">Plan</th> : null}
                    <th scope="col">Time</th><th scope="col">Pace</th>
                    <th scope="col"><span className="sr-only">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {stats.weeks.map((week, i) => ({ week, planned: vsPlan?.weeks[i] ?? null })).reverse().map(({ week, planned }) => (
                    <tr key={week.weekStart}>
                      <th scope="row">{formatDayMonth(week.weekStart)}</th>
                      <td>{week.runs}</td>
                      <td>{week.distanceM > 0 ? formatKm(week.distanceM) : '—'}</td>
                      {vsPlan ? <td>{planned && planned.plannedM > 0 ? formatKm(planned.plannedM) : '—'}</td> : null}
                      <td>{week.durationS > 0 ? formatDuration(week.durationS) : '—'}</td>
                      <td>{formatPaceShort(week.paceSPerKm)}</td>
                      <td>
                        <button
                          type="button"
                          className="rs-row-btn"
                          aria-label={`Details for week of ${formatWeekRange(week.weekStart)}`}
                          onClick={() => setDetailWeek(week.weekStart)}
                        >
                          <Icon name="chevron-right" size={17} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <p className="rs-note">Ticked plan sessions without details count as activities, not distance.</p>
        </>
      )}

      {detailWeek ? (
        <WeekDetailDialog
          weekStart={detailWeek}
          weekStarts={weekStarts}
          history={history}
          today={today}
          range={range}
          activity={activity}
          onWeekChange={setDetailWeek}
          onClose={() => setDetailWeek(null)}
        />
      ) : null}
    </section>
  )
}

// ─── Pickers and summaries ───────────────────────────────────────────────────

/** Native radio buttons styled as a segmented control: arrow keys and screen readers work for free. */
function ActivityPicker({ id, activity, onChange }: {
  id: string
  activity: StatsActivity
  onChange: (activity: StatsActivity) => void
}) {
  return (
    <fieldset className="rs-picker rs-picker--activity">
      <legend className="sr-only">Activity</legend>
      {STATS_ACTIVITIES.map(option => (
        <label key={option} className={option === activity ? 'is-on' : undefined}>
          <input
            type="radio"
            name={`${id}-activity`}
            value={option}
            checked={option === activity}
            onChange={() => onChange(option)}
          />
          <span>{option === 'all' ? 'All' : option === 'run' ? 'Run' : 'Walk'}</span>
        </label>
      ))}
    </fieldset>
  )
}

function RangePicker({ id, range, onChange }: { id: string; range: StatsRange; onChange: (range: StatsRange) => void }) {
  return (
    <fieldset className="rs-picker">
      <legend className="sr-only">Chart range</legend>
      {STATS_RANGES.map(option => (
        <label key={option} className={option === range ? 'is-on' : undefined}>
          <input
            type="radio"
            name={`${id}-range`}
            value={option}
            checked={option === range}
            onChange={() => onChange(option)}
          />
          <span>{option === 52 ? '1 yr' : `${option} wk`}</span>
        </label>
      ))}
    </fieldset>
  )
}

function RangeSummary({ stats, range, activity }: {
  stats: RunningStats
  range: StatsRange
  activity: StatsActivity
}) {
  const { range: now, previousRange: before } = stats
  const change = percentChange(now.distanceM, before.distanceM)
  const perWeek = Math.round(now.distanceM / range)
  return (
    <>
      <b>Last {rangeLabel(range)}:</b>{' '}
      {formatKm(now.distanceM)} · {countPhrase(activity, now.runs)} · {formatKm(perWeek)}/week
      {now.paceSPerKm !== null ? ` · ${formatPaceShort(now.paceSPerKm)}` : ''}
      {change !== null
        ? <span className={change >= 0 ? 'rs-up' : 'rs-down'}> · {change >= 0 ? '+' : '−'}{Math.abs(change)}% vs the {rangeLabel(range)} before</span>
        : null}
    </>
  )
}

function PlanSummary({ vsPlan }: { vsPlan: PlanComparison }) {
  const { pctOfDue, actualM, dueM, weeksOnTarget, weeksFinished } = vsPlan
  const tone = pctOfDue === null ? '' : pctOfDue >= 90 ? 'rs-up' : 'rs-down'
  return (
    <p className="rs-summary rs-summary--plan" aria-live="polite">
      <b>Plan vs actual:</b>{' '}
      {pctOfDue === null
        ? `nothing due yet · ${formatKm(vsPlan.plannedM)} planned in this range`
        : <>
            <span className={tone}>{pctOfDue}%</span> of the distance due ({formatKm(actualM)} of {formatKm(dueM)})
            {weeksFinished > 0 ? ` · ${weeksOnTarget} of ${weeksFinished} finished week${weeksFinished === 1 ? '' : 's'} on target` : ''}
          </>}
    </p>
  )
}

function XAxis({ weeks }: { weeks: readonly WeekStat[] }) {
  const n = weeks.length
  const labels = axisLabels(weeks.map(week => week.weekStart))
  return (
    <div className="rs-chart__x" aria-hidden="true">
      {weeks.map((week, i) => {
        const label = labels[i]
        if (!label) return null
        const last = i === n - 1
        // The last label is right-aligned to the plot edge so it never spills outside the card.
        return (
          <span key={week.weekStart} style={last ? { right: 0 } : { left: `${((i + 0.5) / n) * 100}%`, transform: 'translateX(-50%)' }}>
            {label}
          </span>
        )
      })}
    </div>
  )
}

// ─── Weekly progress ──────────────────────────────────────────────────────────

function DistanceChart({ weeks, vsPlan, activity, onSelectWeek }: {
  weeks: readonly WeekStat[]
  vsPlan: PlanComparison | null
  activity: StatsActivity
  onSelectWeek: (weekStart: string) => void
}) {
  const max = niceKmMax([...weeks, ...(vsPlan?.weeks ?? []).map(entry => ({ distanceM: entry?.plannedM ?? 0 }))])
  const current = weeks[weeks.length - 1]
  const currentPlan = vsPlan?.thisWeek
  const activityText = activity === 'all' ? 'runs and walks' : activity === 'run' ? 'runs' : 'walks'
  const summary = [
    `Weekly distance for ${activityText} over the last ${weeks.length} weeks.`,
    `This week ${formatKm(current.distanceM)}${currentPlan && currentPlan.plannedM > 0 ? ` of ${formatKm(currentPlan.plannedM)} planned` : ''};`,
    `highest ${formatKm(Math.max(...weeks.map(w => w.distanceM)))}.`,
    vsPlan && vsPlan.pctOfDue !== null ? `${vsPlan.pctOfDue}% of the planned distance due so far.` : '',
    'Select a bar to open that week’s details.',
  ].filter(Boolean).join(' ')
  const toPct = (metres: number) => Math.min(100, (metres / 1000 / max) * 100)

  return (
    <figure className={['rs-chart', weeks.length > 16 && 'rs-chart--dense'].filter(Boolean).join(' ')} aria-label={summary}>
      <figcaption className="rs-chart__title">
        Weekly progress <span>km · {activityText}</span>
        <span className="rs-legend" aria-hidden="true">
          {activity === 'all' ? (
            <>
              <i className="rs-key rs-key--run" /> runs
              <i className="rs-key rs-key--walk" /> walks
            </>
          ) : null}
          {vsPlan ? (
            <>
              <i className="rs-key rs-key--plan" /> plan
            </>
          ) : null}
        </span>
      </figcaption>
      <div className="rs-chart__frame">
        <div className="rs-chart__y" aria-hidden="true">
          <span style={{ top: '0%' }}>{max}</span>
          <span style={{ top: '50%' }}>{max / 2}</span>
          <span style={{ top: '100%' }}>0</span>
        </div>
        <div className="rs-chart__plot">
          <i className="rs-grid" style={{ top: '0%' }} />
          <i className="rs-grid" style={{ top: '50%' }} />
          <i className="rs-grid rs-grid--base" style={{ top: '100%' }} />
          <div className="rs-bars">
            {weeks.map((week, i) => {
              const planned = vsPlan?.weeks[i] ?? null
              const plannedM = planned?.plannedM ?? 0
              const hasPlan = plannedM > 0
              // The current week is judged against what is due so far, not the whole week.
              const target = i === weeks.length - 1 ? (planned?.dueM ?? 0) : plannedM
              const met = hasPlan && target > 0 && week.distanceM >= target * ON_TARGET_SHARE
              const activityCount = activity === 'all'
                ? [
                    week.runRuns > 0 ? `${week.runRuns} ${statsActivityLabel('run', week.runRuns)}` : '',
                    week.walkRuns > 0 ? `${week.walkRuns} ${statsActivityLabel('walk', week.walkRuns)}` : '',
                  ].filter(Boolean).join(', ')
                : `${week.runs} ${statsActivityLabel(activity, week.runs)}`
              const tip = [
                formatWeekRange(week.weekStart),
                `${formatKm(week.distanceM)} · ${activityCount}`,
                hasPlan ? `plan ${formatKm(plannedM)}` : '',
              ].filter(Boolean).join(' · ')
              const heightPct = week.distanceM > 0 ? Math.max(toPct(week.distanceM), 1.5) : 0
              const runShare = week.distanceM > 0 ? (week.runDistanceM / week.distanceM) * 100 : 0
              const walkShare = week.distanceM > 0 ? (week.walkDistanceM / week.distanceM) * 100 : 0
              return (
                <button
                  key={week.weekStart}
                  type="button"
                  className={[
                    'rs-bar-hit',
                    i === weeks.length - 1 && 'is-now',
                    hasPlan && 'rs-bar-hit--planned',
                    met && 'is-met',
                  ].filter(Boolean).join(' ')}
                  onClick={() => onSelectWeek(week.weekStart)}
                  aria-label={`${tip}. View week details`}
                  title={`${tip} · View details`}
                >
                  {hasPlan ? <span className="rs-plan" style={{ height: `${toPct(plannedM)}%` }} aria-hidden="true" /> : null}
                  {activity === 'all' ? (
                    <span className="rs-bar-stack" style={{ height: `${heightPct}%` }} aria-hidden="true">
                      {week.runDistanceM > 0 ? (
                        <span className="rs-bar-seg rs-bar-seg--run" style={{ height: `${runShare}%` }} />
                      ) : null}
                      {week.walkDistanceM > 0 ? (
                        <span className="rs-bar-seg rs-bar-seg--walk" style={{ height: `${walkShare}%` }} />
                      ) : null}
                    </span>
                  ) : (
                    <span
                      className={['rs-bar', `rs-bar--${activity}`].filter(Boolean).join(' ')}
                      style={{ height: `${heightPct}%` }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div />
        <XAxis weeks={weeks} />
      </div>
    </figure>
  )
}

// ─── Weekly pace (faster is higher) ───────────────────────────────────────────

function PaceChart({ weeks, activity }: { weeks: readonly WeekStat[]; activity: StatsActivity }) {
  const range = paceRange(weeks)
  if (!range) return null
  const span = range.slow - range.fast
  const n = weeks.length
  const xPct = (i: number) => ((i + 0.5) / n) * 100
  const yPct = (pace: number) => ((pace - range.fast) / span) * 100

  // Consecutive weeks with a pace are joined; gaps break the line.
  const segments: string[] = []
  let current: string[] = []
  weeks.forEach((week, i) => {
    if (week.paceSPerKm === null) {
      if (current.length > 1) segments.push(current.join(' '))
      current = []
      return
    }
    current.push(`${xPct(i)},${yPct(week.paceSPerKm)}`)
  })
  if (current.length > 1) segments.push(current.join(' '))

  const withPace = weeks.filter(week => week.paceSPerKm !== null)
  const latest = withPace[withPace.length - 1]
  const best = withPace.reduce((a, b) => ((b.paceSPerKm ?? Infinity) < (a.paceSPerKm ?? Infinity) ? b : a))
  const summary = `Average pace per week for ${statsActivityLabel(activity)}. Latest ${formatPaceShort(latest.paceSPerKm)} (week of ${formatDayMonth(latest.weekStart)}); fastest ${formatPaceShort(best.paceSPerKm)}.`
  const mid = Math.round((range.fast + range.slow) / 2)

  return (
    <figure className={['rs-chart', n > 16 && 'rs-chart--dense'].filter(Boolean).join(' ')} aria-label={summary}>
      <figcaption className="rs-chart__title">
        Average pace <span>{statsActivityLabel(activity)} · min/km · faster is higher</span>
      </figcaption>
      <div className="rs-chart__frame" aria-hidden="true">
        <div className="rs-chart__y">
          <span style={{ top: '0%' }}>{formatPaceShort(range.fast).replace('/km', '')}</span>
          <span style={{ top: '50%' }}>{formatPaceShort(mid).replace('/km', '')}</span>
          <span style={{ top: '100%' }}>{formatPaceShort(range.slow).replace('/km', '')}</span>
        </div>
        <div className="rs-chart__plot">
          <i className="rs-grid" style={{ top: '0%' }} />
          <i className="rs-grid" style={{ top: '50%' }} />
          <i className="rs-grid rs-grid--base" style={{ top: '100%' }} />
          <svg className="rs-line" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            {segments.map(points => (
              <polyline key={points} points={points} fill="none" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
          {weeks.map((week, i) => week.paceSPerKm === null ? null : (
            <span
              key={week.weekStart}
              className={['rs-dot', i === n - 1 && 'rs-dot--now'].filter(Boolean).join(' ')}
              style={{ left: `${xPct(i)}%`, top: `${yPct(week.paceSPerKm)}%` }}
              title={`${formatDayMonth(week.weekStart)}: ${formatPaceShort(week.paceSPerKm)}`}
            />
          ))}
        </div>
        <div />
        <XAxis weeks={weeks} />
      </div>
    </figure>
  )
}
