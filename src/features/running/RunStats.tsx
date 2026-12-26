import { useId, useMemo, useState } from 'react'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { formatDayMonth } from '../../lib/dates'
import { LS_KEYS, readString, writeString } from '../../lib/localStore'
import type { RunEntry } from './history'
import {
  STATS_RANGES, axisLabels, formatDuration, formatKm, formatPaceShort, niceKmMax, paceRange, parseStatsRange,
  percentChange, rangeLabel, runningStats, type RunningStats, type StatsRange, type WeekStat,
} from './stats'
import { ON_TARGET_SHARE, comparePlan, type PlanComparison } from './planVsActual'
import './runStats.css'

// ─── Running stats: tiles, weekly distance bars and a weekly pace line ───────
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

function signedKm(distanceM: number): string {
  if (distanceM === 0) return 'same as last week'
  return `${distanceM > 0 ? '+' : '−'}${formatKm(Math.abs(distanceM))} vs last week`
}


export default function RunStats({ history, today, plan = null, className }: RunStatsProps) {
  // Remembered per device, like the theme, so the same range shows in every mode.
  const [range, setRangeState] = useState<StatsRange>(readRange)
  const stats = useMemo(() => runningStats(history, today, range), [history, today, range])
  const vsPlan = useMemo(() => comparePlan(stats.weeks, plan, today), [stats.weeks, plan, today])
  const id = useId()

  const setRange = (next: StatsRange) => {
    setRangeState(next)
    writeString(LS_KEYS.runStatsRange, String(next))
  }

  if (stats.totals.runs === 0) return null

  const hasDistance = stats.weeks.some(week => week.distanceM > 0)
  const hasPace = stats.weeks.some(week => week.paceSPerKm !== null)

  return (
    <section className={['rs', className].filter(Boolean).join(' ')} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="rs-title">Stats</h2>

      <dl className="rs-tiles">
        <div className="rs-tile rs-tile--hero">
          <dt>This week</dt>
          <dd>{formatKm(stats.thisWeek.distanceM)}</dd>
          <small>
            {vsPlan?.thisWeek && vsPlan.thisWeek.plannedM > 0
              ? `of ${formatKm(vsPlan.thisWeek.plannedM)} planned · ${formatKm(vsPlan.thisWeek.dueM)} due so far`
              : `${stats.thisWeek.runs} run${stats.thisWeek.runs === 1 ? '' : 's'} · ${signedKm(stats.weekChangeM)}`}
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
          <small>{stats.weekStreak === 1 ? 'week' : 'weeks'} in a row with a run</small>
        </div>
        <div className="rs-tile">
          <dt>Average pace</dt>
          <dd>{formatPaceShort(stats.totals.paceSPerKm)}</dd>
          <small>all activities with distance and time</small>
        </div>
        <div className="rs-tile">
          <dt>All time</dt>
          <dd>{formatKm(stats.totals.distanceM)}</dd>
          <small>{stats.totals.runs} runs{stats.totals.durationS > 0 ? ` · ${formatDuration(stats.totals.durationS)}` : ''}</small>
        </div>
        <div className="rs-tile">
          <dt>Longest run or walk</dt>
          <dd>{stats.longest ? formatKm(stats.longest.distanceM) : '—'}</dd>
          <small>{stats.longest ? formatDayMonth(stats.longest.date) : 'log a distance'}</small>
        </div>
        <div className="rs-tile">
          <dt>Best pace</dt>
          <dd>{stats.fastest ? formatPaceShort(stats.fastest.paceSPerKm) : '—'}</dd>
          <small>{stats.fastest ? `${formatKm(stats.fastest.distanceM)} · ${formatDayMonth(stats.fastest.date)}` : 'runs of 1 km or more'}</small>
        </div>
        <div className="rs-tile">
          <dt>Biggest week</dt>
          <dd>{stats.biggestWeek ? formatKm(stats.biggestWeek.distanceM) : '—'}</dd>
          <small>{stats.biggestWeek ? `from ${formatDayMonth(stats.biggestWeek.weekStart)}` : 'log a distance'}</small>
        </div>
      </dl>

      <div className="rs-range">
        <RangePicker id={id} range={range} onChange={setRange} />
        <RangeSummary stats={stats} range={range} />
      </div>
      {vsPlan ? <PlanSummary vsPlan={vsPlan} /> : null}

      {hasDistance
        ? <DistanceChart weeks={stats.weeks} vsPlan={vsPlan} />
        : <p className="rs-note">Add a distance when you log a run to see weekly distance.</p>}
      {hasPace
        ? <PaceChart weeks={stats.weeks} />
        : <p className="rs-note">Log distance and time together to see your pace trend.</p>}

      <details className="rs-details">
        <summary>Show weekly numbers ({rangeLabel(range)})</summary>
        <table className="rs-table">
          <caption className="sr-only">Runs, distance, time and pace per week, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Week of</th><th scope="col">Runs</th><th scope="col">Distance</th>
              {vsPlan ? <th scope="col">Plan</th> : null}
              <th scope="col">Time</th><th scope="col">Pace</th>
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
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <p className="rs-note">Ticked plan sessions without details count as runs, not distance.</p>
    </section>
  )
}

// ─── Range picker and summary ────────────────────────────────────────────────

/** Native radio buttons styled as a segmented control: arrow keys and screen readers work for free. */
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

function RangeSummary({ stats, range }: { stats: RunningStats; range: StatsRange }) {
  const { range: now, previousRange: before } = stats
  const change = percentChange(now.distanceM, before.distanceM)
  const perWeek = Math.round(now.distanceM / range)
  return (
    <p className="rs-summary" aria-live="polite">
      <b>Last {rangeLabel(range)}:</b>{' '}
      {formatKm(now.distanceM)} · {now.runs} run{now.runs === 1 ? '' : 's'} · {formatKm(perWeek)}/week
      {now.paceSPerKm !== null ? ` · ${formatPaceShort(now.paceSPerKm)}` : ''}
      {change !== null
        ? <span className={change >= 0 ? 'rs-up' : 'rs-down'}> · {change >= 0 ? '+' : '−'}{Math.abs(change)}% vs the {rangeLabel(range)} before</span>
        : null}
    </p>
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
    <div className="rs-chart__x">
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

// ─── Weekly distance ──────────────────────────────────────────────────────────

function DistanceChart({ weeks, vsPlan }: { weeks: readonly WeekStat[]; vsPlan: PlanComparison | null }) {
  const max = niceKmMax([...weeks, ...(vsPlan?.weeks ?? []).map(entry => ({ distanceM: entry?.plannedM ?? 0 }))])
  const current = weeks[weeks.length - 1]
  const currentPlan = vsPlan?.thisWeek
  const summary = [
    `Weekly distance for the last ${weeks.length} weeks.`,
    `This week ${formatKm(current.distanceM)}${currentPlan && currentPlan.plannedM > 0 ? ` of ${formatKm(currentPlan.plannedM)} planned` : ''};`,
    `highest ${formatKm(Math.max(...weeks.map(w => w.distanceM)))}.`,
    vsPlan && vsPlan.pctOfDue !== null ? `${vsPlan.pctOfDue}% of the planned distance due so far.` : '',
  ].filter(Boolean).join(' ')
  const toPct = (metres: number) => Math.min(100, (metres / 1000 / max) * 100)

  return (
    <figure className={['rs-chart', weeks.length > 16 && 'rs-chart--dense'].filter(Boolean).join(' ')} aria-label={summary}>
      <figcaption className="rs-chart__title">
        Weekly distance <span>km</span>
        {vsPlan ? (
          <span className="rs-legend" aria-hidden="true">
            <i className="rs-key rs-key--actual" /> actual
            <i className="rs-key rs-key--plan" /> plan
          </span>
        ) : null}
      </figcaption>
      <div className="rs-chart__frame" aria-hidden="true">
        <div className="rs-chart__y">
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
              const tip = [
                `${formatDayMonth(week.weekStart)}: ${formatKm(week.distanceM)}, ${week.runs} run${week.runs === 1 ? '' : 's'}`,
                hasPlan ? `plan ${formatKm(plannedM)}` : '',
              ].filter(Boolean).join(' · ')
              return (
                <div key={week.weekStart} className="rs-bar-slot" title={tip}>
                  {hasPlan ? <div className="rs-plan" style={{ height: `${toPct(plannedM)}%` }} /> : null}
                  <div
                    className={['rs-bar', i === weeks.length - 1 && 'rs-bar--now', hasPlan && 'rs-bar--planned', met && 'rs-bar--met'].filter(Boolean).join(' ')}
                    style={{ height: `${week.distanceM > 0 ? Math.max(toPct(week.distanceM), 1.5) : 0}%` }}
                  />
                </div>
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

function PaceChart({ weeks }: { weeks: readonly WeekStat[] }) {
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
  const summary = `Average pace per week. Latest ${formatPaceShort(latest.paceSPerKm)} (week of ${formatDayMonth(latest.weekStart)}); fastest ${formatPaceShort(best.paceSPerKm)}.`
  const mid = Math.round((range.fast + range.slow) / 2)

  return (
    <figure className={['rs-chart', n > 16 && 'rs-chart--dense'].filter(Boolean).join(' ')} aria-label={summary}>
      <figcaption className="rs-chart__title">Average pace <span>min/km · faster is higher</span></figcaption>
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
