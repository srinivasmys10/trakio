import { forwardRef, memo, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useActivity } from '../../hooks/useActivity'
import { useToday } from '../../hooks/useToday'
import {
  MONTHS_SHORT, formatDateMedium, localISO, parseISO,
} from '../../lib/dates'
import type { DailyActivity } from '../../lib/workoutPlan'
import Icon from '../../components/Icon'

// ─── Constants ────────────────────────────────────────────────────────────────

const DAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
const CELL = 14
const GAP  = 3

// ─── Colour scale (all theme-aware CSS tokens) ────────────────────────────────

function isActiveDay(day: DailyActivity | undefined): boolean {
  return !!day && (day.dayFullyDone || day.completedCount > 0 || (day.strengthCount ?? 0) > 0)
}

function cellLevelClass(day: DailyActivity | undefined): string {
  if (!day) return 'heat-none'
  if (day.dayFullyDone) return 'heat-done'
  if (day.completedCount === 0) {
    if (day.exerciseCount === 0 && (day.strengthCount ?? 0) === 0) return 'heat-none'
    return 'heat-planned'
  }
  if (day.exerciseCount > 0 && day.completedCount < day.exerciseCount) return 'heat-partial'
  return 'heat-done'
}

function cellLabel(day: DailyActivity | undefined): string {
  if (!day) return 'No workout'
  const exerciseCount = day.exerciseCount
  const strengthCount = day.strengthCount ?? 0
  const exerciseWord = `exercise${exerciseCount !== 1 ? 's' : ''}`
  const strengthWord = `strength workout${strengthCount !== 1 ? 's' : ''}`
  if (!isActiveDay(day)) {
    if (exerciseCount === 0) return 'No workout'
    return `${exerciseCount} ${exerciseWord} planned`
  }
  if (day.dayFullyDone) {
    if (strengthCount > 0) {
      return exerciseCount > 0
        ? `${day.completedCount}/${exerciseCount} ${exerciseWord} · ${strengthCount} ${strengthWord}`
        : `${strengthCount} ${strengthWord} logged`
    }
    return `${exerciseCount} ${exerciseWord} completed`
  }
  if (exerciseCount > 0 && day.completedCount === exerciseCount)
    return `${exerciseCount} ${exerciseWord} completed`
  if (day.completedCount > 0)
    return `${day.completedCount}/${exerciseCount} done`
  return `${strengthCount} ${strengthWord} logged`
}

// ─── Grid builder ─────────────────────────────────────────────────────────────

interface GridCell { date: string; inRange: boolean; dateLabel: string }
interface MonthLabel { label: string; col: number }

function buildSixMonthGrid(periodEnd: Date): {
  weeks:       GridCell[][]
  monthLabels: MonthLabel[]
  periodStart: Date
} {
  const end   = new Date(periodEnd.getFullYear(), periodEnd.getMonth(), periodEnd.getDate())
  const start = new Date(end.getFullYear(), end.getMonth() - 5, 1)

  // Expand to Mon–Sun week boundaries
  const startBound = new Date(start)
  const sdow = startBound.getDay()
  startBound.setDate(startBound.getDate() - (sdow === 0 ? 6 : sdow - 1))

  const endBound = new Date(end)
  const edow = endBound.getDay()
  if (edow !== 0) endBound.setDate(endBound.getDate() + (7 - edow))

  const weeks: GridCell[][] = []
  const rawLabels: { monthKey: string; col: number; year: number; month: number }[] = []
  const seenMonths = new Set<string>()

  const cursor = new Date(startBound)
  let col = 0

  while (cursor <= endBound) {
    const week: GridCell[] = []
    const monthCount: Record<string, number> = {}
    const colStart = new Date(cursor)

    for (let r = 0; r < 7; r++) {
      const iso     = localISO(cursor)
      const inRange = cursor >= start && cursor <= end
      week.push({ date: iso, inRange, dateLabel: formatDateMedium(iso) })
      const mk = `${cursor.getFullYear()}-${cursor.getMonth()}`
      monthCount[mk] = (monthCount[mk] ?? 0) + 1
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(week)

    const dominant = Object.entries(monthCount).sort((a, b) => b[1] - a[1])[0]?.[0]
    if (dominant && !seenMonths.has(dominant)) {
      seenMonths.add(dominant)
      const [yr, mo] = dominant.split('-').map(Number)
      if (colStart >= startBound) {
        rawLabels.push({ monthKey: dominant, col, year: yr, month: mo })
      }
    }
    col++
  }

  // Enforce minimum column gap between labels to prevent overlap.
  const MIN_GAP_COLS = 4
  const monthLabels: MonthLabel[] = []
  let lastCol = -Infinity
  for (const raw of rawLabels) {
    if (raw.col - lastCol >= MIN_GAP_COLS) {
      const isJan   = raw.month === 0
      const isFirst = monthLabels.length === 0
      const label   = isJan || isFirst
        ? `${MONTHS_SHORT[raw.month]} '${String(raw.year).slice(2)}`
        : MONTHS_SHORT[raw.month]
      monthLabels.push({ label, col: raw.col })
      lastCol = raw.col
    }
  }

  return { weeks, monthLabels, periodStart: start }
}

// ─── Memoized heatmap grid ───────────────────────────────────────────────────

interface HeatmapGridProps {
  weeks:       GridCell[][]
  monthLabels: MonthLabel[]
  actMap:      Map<string, DailyActivity>
  todayISO:    string
  onCellShow:  (target: HTMLElement, date: string) => void
  onCellHide:  () => void
}

const heatCellFromEvent = (e: React.SyntheticEvent): HTMLElement | null => {
  const target = e.target as HTMLElement | null
  return (target?.closest?.('[data-heat-date]') as HTMLElement | null) ?? null
}

/**
 * The grid is isolated in a memoized component so tooltip state changes in the
 * parent only update the tooltip overlay instead of re-rendering ~180 cells.
 * Cell interactions are delegated to the grid container (one set of handlers
 * instead of five per cell).
 */
const HeatmapGrid = memo(function HeatmapGrid({
  weeks, monthLabels, actMap, todayISO, onCellShow, onCellHide,
}: HeatmapGridProps) {
  const show = (e: React.SyntheticEvent) => {
    const el = heatCellFromEvent(e)
    if (el?.dataset.heatDate) onCellShow(el, el.dataset.heatDate)
  }
  const hide = (e: React.SyntheticEvent) => {
    const el = heatCellFromEvent(e)
    if (!el) return
    const related = (e as React.MouseEvent | React.FocusEvent).relatedTarget as Node | null
    if (related) {
      const next = (related as HTMLElement).closest?.('[data-heat-date]')
      if (next) return
    }
    onCellHide()
  }

  return (
    <>
      {/* Month label row */}
      <div aria-hidden="true" className="ov-month-row">
        {monthLabels.map((m, i) => (
          <div key={i} className="ov-month-label" style={{ left: m.col * (CELL + GAP) }}>
            {m.label}
          </div>
        ))}
      </div>

      {/* Cell grid */}
      <div
        className="ov-heat-grid"
        onMouseOver={show}
        onMouseOut={hide}
        onFocus={show}
        onBlur={hide}
        onClick={show}
      >
        {weeks.map((week, wi) => (
          <div key={wi} className="ov-week-col">
            {week.map((cell) => {
              if (!cell.inRange) return null
              const day     = actMap.get(cell.date)
              const isToday = cell.date === todayISO
              return (
                <button
                  key={cell.date}
                  type="button"
                  data-heat-date={cell.date}
                  className={`heat-cell ${cellLevelClass(day)}${isToday ? ' heat-cell-today' : ''}`}
                  aria-label={`${cell.dateLabel}: ${cellLabel(day)}`}
                />
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
})

// ─── Tooltip state ────────────────────────────────────────────────────────────

interface TooltipState {
  text:  string
  date:  string
  top:   number
  left:  number
  alignRight: boolean
  rightOffset: number
}

// ─── Isolated tooltip overlay ─────────────────────────────────────────────────

interface CalendarTooltipHandle {
  show: (tooltip: TooltipState) => void
  hide: () => void
}

/**
 * Owns tooltip state so hovering a cell only re-renders this tiny overlay,
 * never the calendar, stats, or recent-sessions list.
 */
const CalendarTooltip = forwardRef<CalendarTooltipHandle>(function CalendarTooltip(_, ref) {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  useImperativeHandle(ref, () => ({
    show: (next: TooltipState) => setTooltip(next),
    hide: () => setTooltip(null),
  }), [])
  if (!tooltip) return null
  return (
    <div
      aria-hidden="true"
      className="ov-tooltip"
      style={{
        top:  tooltip.top,
        left: tooltip.alignRight ? 'auto' : tooltip.left,
        right: tooltip.alignRight ? tooltip.rightOffset : 'auto',
        transform: tooltip.alignRight ? 'none' : 'translateX(-50%)',
      }}
    >
      <strong>{tooltip.date}</strong> — {tooltip.text}
    </div>
  )
})

// ─── Component ────────────────────────────────────────────────────────────────

function WorkoutCalendar() {
  const todayISO = useToday()
  const currentPeriodEnd = useMemo(() => parseISO(todayISO), [todayISO])

  const [periodEnd, setPeriodEnd] = useState<Date>(() => currentPeriodEnd)
  const gridRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<CalendarTooltipHandle>(null)

  const { weeks, monthLabels, periodStart } = useMemo(() => buildSixMonthGrid(periodEnd), [periodEnd])
  const firstCell = weeks[0]?.[0]?.date ?? localISO(periodEnd)
  const lastWeek  = weeks[weeks.length - 1]
  const lastCell  = lastWeek?.[6]?.date ?? localISO(periodEnd)
  const { activity, loading, error, refetch } = useActivity(firstCell, lastCell)

  const derived = useMemo(() => {
    const actMap = new Map(activity.map(d => [d.date, d]))

    // Visit cells in grid order (which is chronological) so we never need to
    // copy and sort the activity list. The grid has ~180 in-range cells.
    const periodAct: DailyActivity[] = []
    let periodDays = 0
    let periodEx = 0
    for (const week of weeks) {
      for (const cell of week) {
        if (!cell.inRange) continue
        const d = actMap.get(cell.date)
        if (!d) continue
        periodAct.push(d)
        if (isActiveDay(d)) periodDays += 1
        periodEx += d.completedCount
      }
    }

    // Streak walking backwards from the anchor day (today, or the period end when viewing history).
    const isCurrentPeriod = localISO(periodEnd) >= todayISO
    const anchorISO = isCurrentPeriod ? todayISO : localISO(periodEnd)
    let streak = 0
    {
      const cur = parseISO(anchorISO)
      for (let i = 0; i < 400; i++) {
        const iso = localISO(cur)
        const d = actMap.get(iso)
        if (!isActiveDay(d)) break
        streak++
        cur.setDate(cur.getDate() - 1)
      }
    }

    // Longest streak inside the visible period (periodAct is already sorted).
    let longestStreak = 0
    {
      let run = 0
      let prevTime: number | null = null
      for (const d of periodAct) {
        if (isActiveDay(d)) {
          const time = parseISO(d.date).getTime()
          const diff = prevTime === null ? 1 : Math.round((time - prevTime) / 86400000)
          run = diff === 1 ? run + 1 : 1
          if (run > longestStreak) longestStreak = run
          prevTime = time
        } else {
          run = 0
          prevTime = null
        }
      }
    }

    // Most recent completed days, walking the sorted list backwards.
    const recent: DailyActivity[] = []
    for (let i = periodAct.length - 1; i >= 0 && recent.length < 8; i--) {
      if (isActiveDay(periodAct[i])) recent.push(periodAct[i])
    }

    return { actMap, periodDays, periodEx, streak, longestStreak, recent, isCurrentPeriod }
  }, [activity, weeks, periodEnd, todayISO])

  const { actMap, periodDays, periodEx, streak, longestStreak, recent, isCurrentPeriod } = derived
  const periodLabel = `${MONTHS_SHORT[periodStart.getMonth()]} ${periodStart.getFullYear()} – ${MONTHS_SHORT[periodEnd.getMonth()]} ${periodEnd.getFullYear()}`

  const totalDays      = periodDays
  const totalExercises = periodEx

  const goBack = () => setPeriodEnd(p => new Date(p.getFullYear(), p.getMonth() - 6, 1))
  const goForward = () => {
    if (isCurrentPeriod) return
    setPeriodEnd(p => {
      const d = new Date(p.getFullYear(), p.getMonth() + 6, 1)
      return d.getTime() > currentPeriodEnd.getTime() ? currentPeriodEnd : d
    })
  }

  const handleCellShow = useCallback((target: HTMLElement, date: string) => {
    if (!gridRef.current) return
    const cellRect      = target.getBoundingClientRect()
    const containerRect = gridRef.current.getBoundingClientRect()
    const top       = cellRect.bottom - containerRect.top + 6
    const centrePx  = cellRect.left - containerRect.left + cellRect.width / 2
    const alignRight = centrePx > containerRect.width - 170
    tooltipRef.current?.show({
      date: formatDateMedium(date),
      text: cellLabel(actMap.get(date)),
      top,
      left: centrePx,
      alignRight,
      rightOffset: gridRef.current.offsetWidth - centrePx,
    })
  }, [actMap])
  const handleCellHide = useCallback(() => tooltipRef.current?.hide(), [])

  if (loading) {
    return (
      <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)', fontSize: 13 }}>
        <div style={{ width: 140, height: 3, background: 'var(--bg-track)', borderRadius: 2, overflow: 'hidden', margin: '0 auto 10px' }}>
          <div style={{ height: '100%', width: '40%', background: 'var(--green)', borderRadius: 2, animation: 'loadSlide 1.2s ease infinite' }} />
        </div>
        Loading activity…
      </div>
    )
  }

  if (error) {
    return (
      <div role="alert" style={{ background: 'color-mix(in srgb, var(--red) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', borderRadius: 14, padding: 14, color: 'var(--red)', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span className="ov-error"><Icon name="alert" size={16} /> {error}</span>
        <button
          type="button"
          onClick={() => void refetch()}
          style={{ minHeight: 44, padding: '8px 16px', borderRadius: 999, border: 'none', background: 'var(--red)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 12, cursor: 'pointer', flexShrink: 0 }}
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="fade-in">
      <h2 className="sr-only">Workout activity overview</h2>

      {/* ── Stats ── */}
      <div className="ov-stats">
        {[
          { label: 'Active Days',  value: totalDays,               sub: 'in view',    tone: 'green' },
          { label: 'Exercises',    value: totalExercises,          sub: 'completed in view', tone: 'primary' },
          { label: 'Streak',       value: `${streak}d`,            sub: isCurrentPeriod ? 'current' : 'at period end', tone: 'amber' },
          { label: 'Best Streak',  value: `${longestStreak}d`,     sub: 'in view',    tone: 'green' },
        ].map(s => (
          <div key={s.label} className="ov-stat-card">
            <h3 className="display ov-stat-title">{s.label}</h3>
            <div className={`display ov-stat-value ov-stat-value--${s.tone}`}>{s.value}</div>
            <div className="ov-stat-sub">{s.sub}</div>
          </div>
        ))}
      </div>

      {/* ── Heatmap card ── */}
      <section aria-label="Activity heatmap" className="ov-heatmap-card">

        {/* Period nav */}
        <div className="ov-period-nav">
          <button
            type="button"
            onClick={goBack}
            aria-label="Previous 6 months"
            className="ov-period-btn"
          ><Icon name="chevron-left" size={20} /></button>

          <div className="ov-period-center">
            <div className="display ov-period-label">{periodLabel}</div>
            <div className="ov-period-sub">
              {periodDays} active day{periodDays !== 1 ? 's' : ''} · {periodEx} exercise{periodEx !== 1 ? 's' : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={goForward}
            disabled={isCurrentPeriod}
            aria-label="Next 6 months"
            className={isCurrentPeriod ? 'ov-period-btn ov-period-btn--disabled' : 'ov-period-btn'}
          ><Icon name="chevron-right" size={20} /></button>
        </div>

        {/* Grid — position:relative so tooltip is anchored here */}
        <div className="ov-grid-row">

          {/* Day-of-week labels */}
          <div aria-hidden="true" className="ov-day-labels">
            {DAY_LABELS.map((label, i) => (
              <div key={i} className="ov-day-label">
                {label}
              </div>
            ))}
          </div>

          {/* Week columns + month labels — inside position:relative div */}
          <div ref={gridRef} className="ov-grid">
            <HeatmapGrid
              weeks={weeks}
              monthLabels={monthLabels}
              actMap={actMap}
              todayISO={todayISO}
              onCellShow={handleCellShow}
              onCellHide={handleCellHide}
            />

            {/* Tooltip — positioned inside gridRef, appears just below the cell */}
            <CalendarTooltip ref={tooltipRef} />
          </div>
        </div>

        {/* Legend */}
        <div className="ov-legend">
          {[
            { tone: 'none',    label: 'No workout' },
            { tone: 'planned', label: 'Planned' },
            { tone: 'partial', label: 'Partial' },
            { tone: 'done',    label: 'Done' },
          ].map(item => (
            <div key={item.label} className="ov-legend-item">
              <div aria-hidden="true" className={`ov-legend-dot ov-legend-dot--${item.tone}`} />
              <span className="ov-legend-label">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── Recent sessions ── */}
      <section className="ov-recent">
        <h2 className="display ov-recent-title">
          Recent sessions
        </h2>

        {recent.map(d => {
          const dt  = parseISO(d.date)
          const pct = d.exerciseCount > 0
            ? Math.round((d.completedCount / d.exerciseCount) * 100)
            : (d.dayFullyDone || (d.strengthCount ?? 0) > 0 ? 100 : 0)
          const ratioLabel = d.exerciseCount > 0
            ? `${d.completedCount}/${d.exerciseCount}${(d.strengthCount ?? 0) > 0 ? ` · ${d.strengthCount} strength` : ''}`
            : `${d.strengthCount ?? 0} strength`
          return (
            <div key={d.date} className="ov-recent-row">
              <div className="ov-recent-date">
                <div className="display ov-recent-day">{dt.getDate()}</div>
                <div className="ov-recent-month">{MONTHS_SHORT[dt.getMonth()]}</div>
              </div>
              <div className="ov-recent-body">
                <div className="ov-recent-top">
                  <span className="ov-recent-weekday">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()]}</span>
                  <span className={d.dayFullyDone ? 'ov-recent-ratio ov-recent-ratio--done' : 'ov-recent-ratio'}>
                    {ratioLabel}{d.dayFullyDone && <span className="check-mark" aria-hidden="true" />}
                  </span>
                </div>
                <div className="ov-recent-track">
                  <div
                    className={d.dayFullyDone ? 'ov-recent-fill ov-recent-fill--done' : 'ov-recent-fill'}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <div className={d.dayFullyDone ? 'ov-recent-badge ov-recent-badge--done' : 'ov-recent-badge'}>
                {pct}%
              </div>
            </div>
          )
        })}

        {recent.length === 0 && (
          <div className="ov-recent-empty">
            <div aria-hidden="true" className="ov-recent-empty-icon"><Icon name="workout" size={28} /></div>
            No completed workouts yet.
          </div>
        )}
      </section>
    </div>
  )
}

export default memo(WorkoutCalendar)
