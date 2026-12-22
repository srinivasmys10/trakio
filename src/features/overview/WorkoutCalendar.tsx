import { useRef, useState } from 'react'
import { useActivity } from '../../hooks/useActivity'
import { useToday } from '../../hooks/useToday'
import {
  MONTHS_SHORT, formatDateMedium, localISO, parseISO,
} from '../../lib/dates'
import type { DailyActivity } from '../../lib/workoutPlan'

// ─── Constants ────────────────────────────────────────────────────────────────

const DAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
const CELL = 14
const GAP  = 3

// ─── Colour scale (all theme-aware CSS tokens) ────────────────────────────────

function cellColor(day: DailyActivity | undefined, inRange: boolean): string {
  if (!inRange) return 'transparent'
  if (!day || day.exerciseCount === 0) return 'var(--heat-none)'
  if (day.completedCount === 0) return 'var(--heat-planned)'
  if (day.completedCount < day.exerciseCount && !day.dayFullyDone) return 'var(--heat-partial)'
  return 'var(--heat-done)'
}

function cellLabel(day: DailyActivity | undefined): string {
  if (!day || day.exerciseCount === 0) return 'No workout'
  if (day.completedCount === 0)
    return `${day.exerciseCount} exercise${day.exerciseCount !== 1 ? 's' : ''} planned`
  if (day.dayFullyDone || day.completedCount === day.exerciseCount)
    return `✓ ${day.exerciseCount} exercise${day.exerciseCount !== 1 ? 's' : ''} completed`
  return `${day.completedCount}/${day.exerciseCount} done`
}

// ─── Grid builder ─────────────────────────────────────────────────────────────

interface GridCell { date: string; inRange: boolean }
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
      week.push({ date: iso, inRange })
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

// ─── Tooltip state ────────────────────────────────────────────────────────────

interface TooltipState {
  text:  string
  date:  string
  top:   number
  left:  number
  alignRight: boolean
  rightOffset: number
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function WorkoutCalendar() {
  const todayISO = useToday()
  const currentPeriodEnd = parseISO(todayISO)

  const [periodEnd, setPeriodEnd] = useState<Date>(() => currentPeriodEnd)
  const [tooltip,   setTooltip]   = useState<TooltipState | null>(null)

  const gridRef = useRef<HTMLDivElement>(null)

  const { weeks, monthLabels, periodStart } = buildSixMonthGrid(periodEnd)
  const firstCell = weeks[0]?.[0]?.date ?? localISO(periodEnd)
  const lastWeek  = weeks[weeks.length - 1]
  const lastCell  = lastWeek?.[6]?.date ?? localISO(periodEnd)
  const { activity, loading, error, refetch } = useActivity(firstCell, lastCell)

  const actMap      = new Map(activity.map(d => [d.date, d]))
  const periodLabel = `${MONTHS_SHORT[periodStart.getMonth()]} ${periodStart.getFullYear()} – ${MONTHS_SHORT[periodEnd.getMonth()]} ${periodEnd.getFullYear()}`

  const visibleDates = weeks.flatMap(w => w.filter(c => c.inRange).map(c => c.date))
  const periodAct    = visibleDates
    .map(d => actMap.get(d))
    .filter((d): d is DailyActivity => Boolean(d))
  const periodDays = periodAct.filter(d => d.completedCount > 0).length
  const periodEx   = periodAct.reduce((s, d) => s + d.completedCount, 0)

  const totalDays      = periodDays
  const totalExercises = periodEx

  // Streak walking backwards from the anchor day (today, or the period end when viewing history).
  const isCurrentPeriod = localISO(periodEnd) >= todayISO
  const anchorISO = isCurrentPeriod ? todayISO : localISO(periodEnd)
  let streak = 0
  {
    const cur = parseISO(anchorISO)
    for (let i = 0; i < 400; i++) {
      const iso = localISO(cur)
      const d = actMap.get(iso)
      if (!d || d.completedCount === 0) break
      streak++
      cur.setDate(cur.getDate() - 1)
    }
  }

  // Longest streak inside the visible period.
  let longestStreak = 0
  {
    let run = 0
    let prev: Date | null = null
    for (const d of [...periodAct].sort((a, b) => a.date.localeCompare(b.date))) {
      if (d.completedCount > 0) {
        const dt = parseISO(d.date)
        const diff = prev ? Math.round((dt.getTime() - prev.getTime()) / 86400000) : 1
        run = diff === 1 ? run + 1 : 1
        longestStreak = Math.max(longestStreak, run)
        prev = dt
      } else {
        run = 0
        prev = null
      }
    }
  }

  const recent = [...periodAct]
    .filter(d => d.completedCount > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)

  const goBack = () => setPeriodEnd(p => new Date(p.getFullYear(), p.getMonth() - 6, 1))
  const goForward = () => {
    if (isCurrentPeriod) return
    setPeriodEnd(p => {
      const d = new Date(p.getFullYear(), p.getMonth() + 6, 1)
      return d.getTime() > currentPeriodEnd.getTime() ? currentPeriodEnd : d
    })
  }

  const handleCellShow = (
    e: React.MouseEvent<HTMLButtonElement> | React.FocusEvent<HTMLButtonElement>,
    cell: GridCell,
    day: DailyActivity | undefined,
  ) => {
    if (!cell.inRange || !gridRef.current) return
    const cellRect      = e.currentTarget.getBoundingClientRect()
    const containerRect = gridRef.current.getBoundingClientRect()
    const top       = cellRect.bottom - containerRect.top + 6
    const centrePx  = cellRect.left - containerRect.left + cellRect.width / 2
    const alignRight = centrePx > containerRect.width - 170
    setTooltip({
      date: formatDateMedium(cell.date),
      text: cellLabel(day),
      top,
      left: centrePx,
      alignRight,
      rightOffset: gridRef.current.offsetWidth - centrePx,
    })
  }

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
        <span>⚠ {error}</span>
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
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
        {[
          { label: 'Active Days',  value: totalDays,               sub: 'in view',    color: 'var(--green)' },
          { label: 'Exercises',    value: totalExercises,          sub: 'completed in view', color: 'var(--text-primary)' },
          { label: 'Streak',       value: `${streak}d`,            sub: isCurrentPeriod ? 'current' : 'at period end', color: 'var(--amber)' },
          { label: 'Best Streak',  value: `${longestStreak}d`,     sub: 'in view',    color: 'var(--green)' },
        ].map(s => (
          <div key={s.label} style={{ background: 'var(--surface)', borderRadius: 24, padding: '16px 18px' }}>
            <h3 className="display" style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, fontWeight: 500 }}>{s.label}</h3>
            <div className="display" style={{ fontSize: 44, lineHeight: 1.05, color: s.color, marginTop: 8 }}>{s.value}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{s.sub}</div>
          </div>
        ))}
      </div>

      {/* ── Heatmap card ── */}
      <section aria-label="Activity heatmap" style={{ background: 'var(--surface)', borderRadius: 24, padding: '18px 16px 16px', overflowX: 'auto' }}>

        {/* Period nav */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <button
            type="button"
            onClick={goBack}
            aria-label="Previous 6 months"
            style={{ background: 'var(--bg-input)', border: 'none', borderRadius: '50%', color: 'var(--text-primary)', width: 44, height: 44, cursor: 'pointer', fontSize: 20, fontWeight: 700, flexShrink: 0 }}
          >‹</button>

          <div style={{ textAlign: 'center' }}>
            <div className="display" style={{ fontSize: 16, color: 'var(--text-primary)' }}>{periodLabel}</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
              {periodDays} active day{periodDays !== 1 ? 's' : ''} · {periodEx} exercise{periodEx !== 1 ? 's' : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={goForward}
            disabled={isCurrentPeriod}
            aria-label="Next 6 months"
            style={{ background: isCurrentPeriod ? 'transparent' : 'var(--bg-input)', border: 'none', borderRadius: '50%', color: isCurrentPeriod ? 'var(--text-faint)' : 'var(--text-primary)', width: 44, height: 44, cursor: isCurrentPeriod ? 'default' : 'pointer', fontSize: 20, fontWeight: 700, flexShrink: 0 }}
          >›</button>
        </div>

        {/* Grid — position:relative so tooltip is anchored here */}
        <div style={{ display: 'flex', gap: GAP }}>

          {/* Day-of-week labels */}
          <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: GAP, paddingTop: 22, flexShrink: 0 }}>
            {DAY_LABELS.map((label, i) => (
              <div key={i} style={{ height: CELL, fontSize: 9, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', width: 26, justifyContent: 'flex-end', paddingRight: 4 }}>
                {label}
              </div>
            ))}
          </div>

          {/* Week columns + month labels — inside position:relative div */}
          <div ref={gridRef} style={{ position: 'relative', flexShrink: 0 }}>

            {/* Month label row */}
            <div aria-hidden="true" style={{ position: 'relative', height: 20, marginBottom: 2 }}>
              {monthLabels.map((m, i) => (
                <div key={i} style={{
                  position: 'absolute',
                  left: m.col * (CELL + GAP),
                  top: 0,
                  fontSize: 10, color: 'var(--text-muted)', fontWeight: 600,
                  whiteSpace: 'nowrap',
                  maxWidth: 50,
                  overflow: 'hidden',
                }}>
                  {m.label}
                </div>
              ))}
            </div>

            {/* Cell grid */}
            <div style={{ display: 'flex', gap: GAP }}>
              {weeks.map((week, wi) => (
                <div key={wi} style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
                  {week.map((cell, ri) => {
                    const day    = actMap.get(cell.date)
                    const color  = cellColor(day, cell.inRange)
                    const isToday = cell.date === todayISO && cell.inRange
                    if (!cell.inRange) {
                      return null
                    }
                    return (
                      <button
                        key={ri}
                        type="button"
                        aria-label={`${formatDateMedium(cell.date)}: ${cellLabel(day)}`}
                        onMouseEnter={e => handleCellShow(e, cell, day)}
                        onMouseLeave={() => setTooltip(null)}
                        onFocus={e => handleCellShow(e, cell, day)}
                        onBlur={() => setTooltip(null)}
                        onClick={e => handleCellShow(e, cell, day)}
                        style={{
                          width: CELL, height: CELL, borderRadius: '50%',
                          background: color,
                          border: isToday
                            ? '2px solid var(--text-primary)'
                            : '1px solid color-mix(in srgb, var(--text-muted) 12%, transparent)',
                          cursor: 'pointer',
                          flexShrink: 0, boxSizing: 'border-box',
                          transition: 'transform 0.1s',
                          padding: 0,
                        }}
                      />
                    )
                  })}
                </div>
              ))}
            </div>

            {/* Tooltip — positioned inside gridRef, appears just below the cell */}
            {tooltip && (
              <div aria-hidden="true" style={{
                position: 'absolute',
                top:  tooltip.top,
                left: tooltip.alignRight ? 'auto' : tooltip.left,
                right: tooltip.alignRight ? tooltip.rightOffset : 'auto',
                transform: tooltip.alignRight ? 'none' : 'translateX(-50%)',
                background: 'var(--bg-dropdown)',
                border: '1px solid var(--border-input)',
                borderRadius: 7,
                padding: '5px 10px',
                fontSize: 11,
                color: 'var(--text-primary)',
                pointerEvents: 'none',
                zIndex: 100,
                whiteSpace: 'nowrap',
                boxShadow: 'var(--shadow)',
              }}>
                <strong>{tooltip.date}</strong> — {tooltip.text}
              </div>
            )}
          </div>
        </div>

        {/* Legend */}
        <div style={{ display: 'flex', gap: 14, marginTop: 14, flexWrap: 'wrap' }}>
          {[
            { color: 'var(--heat-none)',    label: 'No workout' },
            { color: 'var(--heat-planned)', label: 'Planned' },
            { color: 'var(--heat-partial)', label: 'Partial' },
            { color: 'var(--heat-done)',    label: 'Done' },
          ].map(item => (
            <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: item.color }} />
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── Recent sessions ── */}
      <section style={{ marginTop: 18 }}>
        <h2 className="display" style={{ fontSize: 18, color: 'var(--text-primary)', margin: '6px 4px 12px' }}>
          Recent Sessions
        </h2>

        {recent.map(d => {
          const dt  = parseISO(d.date)
          const pct = Math.round((d.completedCount / d.exerciseCount) * 100)
          return (
            <div key={d.date} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', marginBottom: 8, background: 'var(--surface)', borderRadius: 24 }}>
              <div style={{ flexShrink: 0, textAlign: 'center', width: 34 }}>
                <div className="display" style={{ fontSize: 22, color: 'var(--text-primary)', lineHeight: 1 }}>{dt.getDate()}</div>
                <div style={{ fontSize: 9, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{MONTHS_SHORT[dt.getMonth()]}</div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()]}</span>
                  <span style={{ fontSize: 10, color: d.dayFullyDone ? 'var(--green)' : 'var(--text-muted)', fontWeight: 700 }}>{d.completedCount}/{d.exerciseCount}{d.dayFullyDone ? ' ✓' : ''}</span>
                </div>
                <div style={{ height: 10, background: 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: d.dayFullyDone ? 'var(--green)' : 'var(--amber)', borderRadius: 999, transition: 'width 0.4s' }} />
                </div>
              </div>
              <div style={{ flexShrink: 0, fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: d.dayFullyDone ? 'var(--green)' : 'var(--amber)', color: 'var(--on-accent)', border: 'none' }}>
                {pct}%
              </div>
            </div>
          )
        })}

        {recent.length === 0 && (
          <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-muted)', fontSize: 13 }}>
            <div aria-hidden="true" style={{ fontSize: 32, marginBottom: 8 }}>💪</div>
            No completed workouts yet.
          </div>
        )}
      </section>
    </div>
  )
}
