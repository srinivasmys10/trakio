/* eslint-disable react-refresh/only-export-components */
import { useId, type ReactNode } from 'react'
import type { ExerciseType } from '../../types'
import type { DayNode, ModeExercise, ModeSlot, RunPlan } from '../data'
import type { ModeRunSession } from '../marathon'
import { paceSecondsPerKm } from '../../lib/runLogs'
import { muscleName } from '../muscles'
import { DOW_SHORT, cx } from '../format'

// ─── Deterministic textile visuals ───────────────────────────────────────────
// Everything here is thread and loom: exercises become weft picks whose dye and
// weave come from the exercise type and whose marker thread comes from the
// primary muscle. Completed picks are woven into the cloth; pending picks hang
// as exposed floats. No images, no randomness at render time.

export function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export type WeavePattern = 'twill' | 'herringbone' | 'basket' | 'satin' | 'dobby' | 'plain'

export interface WeaveLook {
  color: string
  colorName: string
  pattern: WeavePattern
  patternLabel: string
}

const LOOKS: Record<ExerciseType, WeaveLook> = {
  upper_body: { color: 'var(--lm-indigo)', colorName: 'Indigo', pattern: 'twill', patternLabel: 'Twill' },
  lower_body: { color: 'var(--lm-madder)', colorName: 'Madder red', pattern: 'herringbone', patternLabel: 'Herringbone' },
  core: { color: 'var(--lm-marigold)', colorName: 'Marigold', pattern: 'basket', patternLabel: 'Basket weave' },
  cardio: { color: 'var(--lm-madder-deep)', colorName: 'Deep madder', pattern: 'satin', patternLabel: 'Satin' },
  full_body: { color: 'var(--lm-charcoal-fill)', colorName: 'Charcoal', pattern: 'dobby', patternLabel: 'Dobby spot' },
  flexibility: { color: 'var(--lm-linen-deep)', colorName: 'Undyed linen', pattern: 'plain', patternLabel: 'Plain weave' },
  other: { color: 'var(--lm-charcoal-soft)', colorName: 'Soft charcoal', pattern: 'plain', patternLabel: 'Plain weave' },
}

export function weaveLook(exercise: ModeExercise): WeaveLook {
  return LOOKS[exercise.exerciseType] ?? LOOKS.other
}

export function usePatternId() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, '')
}

function WeavePatterns({ uid }: { uid: string }) {
  return (
    <defs>
      <pattern id={`${uid}-twill`} width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M-2 2 2-2M0 8 8 0M6 10 10 6" fill="none" stroke="var(--lm-pattern-ink)" strokeWidth="1.5" />
      </pattern>
      <pattern id={`${uid}-herringbone`} width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M0 6 6 0 12 6M0 12 6 6 12 12" fill="none" stroke="var(--lm-pattern-ink)" strokeWidth="1.3" />
      </pattern>
      <pattern id={`${uid}-basket`} width="10" height="10" patternUnits="userSpaceOnUse">
        <path d="M0 5h10M5 0v10" fill="none" stroke="var(--lm-pattern-ink)" strokeWidth="1.4" />
      </pattern>
      <pattern id={`${uid}-satin`} width="8" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 1.5h8M0 4.5h8" fill="none" stroke="var(--lm-pattern-ink)" strokeWidth="1.2" />
      </pattern>
      <pattern id={`${uid}-dobby`} width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="2.2" cy="2.2" r="1.15" fill="var(--lm-pattern-ink)" />
        <circle cx="6.2" cy="6.2" r="1.15" fill="var(--lm-pattern-ink)" />
      </pattern>
      <pattern id={`${uid}-plain`} width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 3h6M3 0v6" fill="none" stroke="var(--lm-pattern-ink)" strokeWidth="0.9" />
      </pattern>
    </defs>
  )
}

export function swatchLabel(exercise: ModeExercise): string {
  const look = weaveLook(exercise)
  return `${look.colorName} · ${look.patternLabel}`
}

export function muscleMarker(exercise: ModeExercise): { x: number; name: string } {
  const primary = exercise.muscleAreas[0] ?? exercise.name
  const seed = hashSeed(primary)
  return { x: 96 + (seed % 448), name: exercise.muscleAreas[0] ? muscleName(exercise.muscleAreas[0]) : 'whole body' }
}

// ─── Swatch card (library, rows) ─────────────────────────────────────────────

export function WeaveSwatch({ exercise, sets, done = true, compact = false }: {
  exercise: ModeExercise
  sets?: number
  done?: boolean
  compact?: boolean
}) {
  const uid = usePatternId()
  const look = weaveLook(exercise)
  const rows = Math.max(1, Math.min(6, Math.round(sets ?? exercise.defaultSets) || 1))
  const marker = muscleMarker(exercise)
  const markerX = 14 + ((marker.x - 96) / 448) * 92
  const rowH = 58 / rows

  return (
    <svg
      className={cx('lm-swatch-svg', compact && 'is-compact')}
      viewBox="0 0 120 96"
      aria-hidden="true"
      focusable="false"
    >
      <WeavePatterns uid={uid} />
      <rect x="3" y="3" width="114" height="90" rx="3" className="lm-swatch__ground" />
      {Array.from({ length: 14 }, (_, i) => (
        <line key={i} x1={10 + i * 8} y1="7" x2={10 + i * 8} y2="89" className="lm-swatch__warp" />
      ))}
      {Array.from({ length: rows }, (_, i) => {
        const y = 85 - i * rowH
        const h = Math.min(14, rowH - 1.4)
        if (done) {
          return (
            <g key={i}>
              <rect x="9" y={y - h} width="102" height={h} rx="1.4" fill={look.color} />
              <rect x="9" y={y - h} width="102" height={h} rx="1.4" fill={`url(#${uid}-${look.pattern})`} />
              <line x1="9" y1={y - h + 0.7} x2="111" y2={y - h + 0.7} stroke="var(--lm-thread-shade)" strokeWidth="0.7" opacity="0.55" />
            </g>
          )
        }
        return (
          <line
            key={i}
            x1="9"
            y1={y - h / 2}
            x2="111"
            y2={y - h / 2}
            stroke={look.color}
            strokeWidth="2.2"
            strokeDasharray="6 4"
            strokeLinecap="round"
          />
        )
      })}
      {done ? <line x1={markerX} y1="14" x2={markerX} y2="86" className="lm-swatch__marker" /> : null}
      <rect x="8" y="8" width="104" height="80" rx="1.5" className="lm-swatch__selvedge" />
    </svg>
  )
}

// ─── Today's loom ────────────────────────────────────────────────────────────

export function LoomArt({ slots, complete, onToggle, busy }: {
  slots: ModeSlot[]
  complete: boolean
  onToggle: (slot: ModeSlot) => void
  busy: boolean
}) {
  const uid = usePatternId()
  const count = slots.length
  const spacing = count <= 3 ? 58 : Math.min(44, 230 / count)
  const startY = count <= 3 ? 112 : 78
  const warpCount = 37
  const warpX = (i: number) => 58 + i * ((566 - 58) / (warpCount - 1))
  const nextPending = slots.find(slot => !slot.done) ?? null
  const nextIndex = nextPending ? slots.indexOf(nextPending) : -1
  const nextY = nextIndex >= 0 ? startY + nextIndex * spacing : 0
  const nextLook = nextPending ? weaveLook(nextPending.exercise) : null
  const bandW = 498

  return (
    <svg
      className={cx('lm-loom', complete && 'is-complete')}
      viewBox="0 0 640 334"
      role="group"
      aria-label={`Loom with ${count} ${count === 1 ? 'pick' : 'picks'}. ${slots.filter(slot => slot.done).length} woven.`}
    >
      <WeavePatterns uid={uid} />
      {/* Frame */}
      <rect x="14" y="22" width="612" height="20" rx="5" className="lm-loom__wood" />
      <rect x="20" y="40" width="20" height="262" rx="5" className="lm-loom__wood lm-loom__wood--side" />
      <rect x="600" y="40" width="20" height="262" rx="5" className="lm-loom__wood lm-loom__wood--side" />
      <rect x="14" y="296" width="612" height="20" rx="5" className="lm-loom__wood" />
      <line x1="32" y1="32" x2="608" y2="32" className="lm-loom__nail" />
      <line x1="32" y1="306" x2="608" y2="306" className="lm-loom__nail" />
      {/* Warp */}
      {Array.from({ length: warpCount }, (_, i) => (
        <line
          key={i}
          x1={warpX(i)}
          y1="44"
          x2={warpX(i)}
          y2="296"
          className={cx('lm-loom__warp', i % 4 === 0 && 'is-strong')}
        />
      ))}
      {!complete && count > 0 ? (
        <g aria-hidden="true">
          {slots.every(slot => !slot.done) ? (
            <text x="324" y="186" textAnchor="middle" className="lm-loom__note">
              The warp is strung — throw the shuttle to start the cloth
            </text>
          ) : null}
        </g>
      ) : null}
      {count === 0 ? (
        <text x="324" y="180" textAnchor="middle" className="lm-loom__note">
          The loom is bare — dress it with today’s picks
        </text>
      ) : null}
      {/* Marker threads for primary muscles */}
      {Array.from(new Set(slots.map(slot => muscleMarker(slot.exercise).x))).map(x => (
        <line key={x} x1={x} y1="46" x2={x} y2="294" className="lm-loom__marker" />
      ))}
      {/* Picks */}
      {slots.map((slot, index) => {
        const look = weaveLook(slot.exercise)
        const yc = startY + index * spacing
        const h = Math.min(26, spacing * 0.6)
        const top = yc - h / 2
        const marker = muscleMarker(slot.exercise)
        const label = `${slot.exercise.name}, ${slot.sets} sets, ${look.colorName} ${look.patternLabel}, ${
          slot.done ? 'woven in — mark as pending' : 'exposed float — weave this pick'
        }`
        const activate = () => { if (!busy) onToggle(slot) }
        return (
          <g
            key={slot.id}
            className={cx('lm-pick', slot.done && 'is-woven', !slot.done && 'is-float')}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={slot.done}
            onClick={activate}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                activate()
              }
            }}
          >
            <title>{label}</title>
            <rect x="58" y={yc - Math.max(18, spacing / 2)} width={bandW + 16} height={Math.max(36, spacing)} fill="transparent" />
            <rect
              className="lm-pick__focus"
              x="62"
              y={top - 6}
              width={bandW + 8}
              height={h + 12}
              rx="6"
              fill="none"
            />
            {slot.done ? (
              <>
                <path d={`M${66 + bandW} ${top} l10 ${h / 2} l-10 ${h / 2}Z`} fill={look.color} opacity="0.85" />
                <rect x="66" y={top} width={bandW} height={h} rx="2.5" fill={look.color} />
                <rect x="66" y={top} width={bandW} height={h} rx="2.5" fill={`url(#${uid}-${look.pattern})`} />
                <line x1="66" y1={top + 1} x2={66 + bandW} y2={top + 1} stroke="var(--lm-thread-shade)" strokeWidth="1" opacity="0.5" />
                <line x1="66" y1={top + h - 1} x2={66 + bandW} y2={top + h - 1} stroke="var(--lm-thread-shade)" strokeWidth="1" opacity="0.35" />
                <line x1={marker.x} y1={top + 2} x2={marker.x} y2={top + h - 2} stroke="var(--lm-marker-thread)" strokeWidth="2" opacity="0.55" />
                {Array.from({ length: 10 }, (_, i) => (
                  <line
                    key={i}
                    x1={76 + i * 52}
                    y1={top + 3}
                    x2={76 + i * 52}
                    y2={top + h - 3}
                    stroke="var(--lm-thread-shade)"
                    strokeWidth="1"
                    opacity="0.28"
                  />
                ))}
                <g transform={`translate(66 ${yc})`} className="lm-pick__tick">
                  <path d="M-5 0 l5 5 l9 -10" fill="none" stroke="var(--lm-marker-thread)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </>
            ) : (
              <>
                <line x1="64" y1={yc} x2={66 + bandW + 14} y2={yc} stroke={look.color} strokeWidth="2.4" strokeDasharray="9 6" strokeLinecap="round" />
                <line x1="64" y1={yc - 4} x2={66 + bandW + 8} y2={yc - 4} stroke={look.color} strokeWidth="1.2" strokeDasharray="4 8" strokeLinecap="round" opacity="0.6" />
                <line x1="64" y1={yc + 4} x2={66 + bandW + 8} y2={yc + 4} stroke={look.color} strokeWidth="1.2" strokeDasharray="4 8" strokeLinecap="round" opacity="0.6" />
                <path
                  d={`M${66 + bandW + 16} ${yc} q11 -6 8 -14 q-2 -7 -9 -5`}
                  fill="none"
                  stroke={look.color}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </>
            )}
          </g>
        )
      })}
      {/* Shuttle poised at the next pending pick */}
      {nextPending && nextLook ? (
        <g transform={`translate(74 ${nextY})`} aria-hidden="true">
          <g className="lm-shuttle">
            <path d="M0 0 C14 -12 44 -12 64 0 C44 12 14 12 0 0Z" fill="var(--lm-wood-warm)" stroke="var(--lm-charcoal-fill)" strokeWidth="1.4" />
            <rect x="22" y="-4.4" width="20" height="8.8" rx="2.4" fill={nextLook.color} stroke="var(--lm-linen)" strokeWidth="1" />
            <line x1="6" y1="0" x2="20" y2="0" stroke="var(--lm-charcoal-fill)" strokeWidth="1" opacity="0.6" />
            <line x1="44" y1="0" x2="58" y2="0" stroke="var(--lm-charcoal-fill)" strokeWidth="1" opacity="0.6" />
          </g>
        </g>
      ) : null}
      {complete && count > 0 ? (
        <g transform="translate(592 46)" aria-hidden="true">
          <circle r="8" className="lm-brass" />
          <circle r="2.4" className="lm-brass__hole" />
          <path d="M0 -8 v-9" stroke="var(--lm-brass)" strokeWidth="2" />
        </g>
      ) : null}
    </svg>
  )
}

// ─── Week panel tapestry ─────────────────────────────────────────────────────

export function MiniCloth({ day }: { day: DayNode }) {
  const uid = usePatternId()
  const visible = day.slots.slice(0, 5)
  const rows = Math.max(3, visible.length)
  const rowH = 64 / rows
  const extra = day.slots.length - visible.length

  return (
    <svg className="lm-mini" viewBox="0 0 152 120" aria-hidden="true" focusable="false">
      <WeavePatterns uid={uid} />
      <rect x="6" y="5" width="140" height="108" rx="2" className="lm-mini__ground" />
      {Array.from({ length: 15 }, (_, i) => (
        <line key={i} x1={12 + i * 9} y1="9" x2={12 + i * 9} y2="109" className="lm-mini__warp" />
      ))}
      {visible.length === 0 ? (
        <text x="76" y="64" textAnchor="middle" className="lm-mini__note">bare warp</text>
      ) : (
        visible.map((slot, index) => {
          const look = weaveLook(slot.exercise)
          const y = 103 - index * rowH
          const h = rowH - 2.2
          if (slot.done) {
            return (
              <g key={slot.id}>
                <rect x="14" y={y - h} width="124" height={h} rx="1.2" fill={look.color} />
                <rect x="14" y={y - h} width="124" height={h} rx="1.2" fill={`url(#${uid}-${look.pattern})`} />
                <line x1="14" y1={y - h + 0.6} x2="138" y2={y - h + 0.6} stroke="var(--lm-thread-shade)" strokeWidth="0.6" opacity="0.5" />
              </g>
            )
          }
          return (
            <g key={slot.id}>
              <line x1="14" y1={y - h / 2} x2="138" y2={y - h / 2} stroke={look.color} strokeWidth="2.2" strokeDasharray="5 4" strokeLinecap="round" />
              <line x1="14" y1={y - h / 2 - 2.6} x2="138" y2={y - h / 2 - 2.6} stroke={look.color} strokeWidth="1" strokeDasharray="3 7" strokeLinecap="round" opacity="0.5" />
            </g>
          )
        })
      )}
      {extra > 0 ? (
        <g>
          <rect x="124" y="10" width="20" height="16" rx="8" className="lm-mini__extra" />
          <text x="134" y="21.5" textAnchor="middle" className="lm-mini__extra-text">+{extra}</text>
        </g>
      ) : null}
      <rect x="10" y="9" width="132" height="100" rx="1" className="lm-mini__selvedge" />
      {day.complete && day.slots.length > 0 ? (
        <g transform="translate(139 11)" className="lm-pin" aria-hidden="true">
          <circle r="7.5" className="lm-brass" />
          <circle r="2.2" className="lm-brass__hole" />
        </g>
      ) : null}
    </svg>
  )
}

export function ClothPanelStatus({ day }: { day: DayNode }) {
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  if (total === 0) return <span className="lm-cloth-panel__status">Bare warp · nothing planned</span>
  if (day.complete) return <span className="lm-cloth-panel__status is-woven">Cloth woven · pinned</span>
  return (
    <span className="lm-cloth-panel__status">
      {done} of {total} {total === 1 ? 'pick' : 'picks'} woven{total - done > 0 ? ` · ${total - done} float${total - done === 1 ? '' : 's'} loose` : ''}
    </span>
  )
}

// ─── Running: the woven runner ───────────────────────────────────────────────

export function RunnerArt({ runs, selectedWeek, onLog }: {
  runs: RunPlan
  selectedWeek: number
  onLog: (session: ModeRunSession) => void
}) {
  const uid = usePatternId()
  const totalWeeks = Math.max(1, runs.totalWeeks)
  const weekW = 112
  const padX = 52
  const width = padX * 2 + totalWeeks * weekW
  const height = 264
  const top = 56
  const clothH = 142
  const bottom = top + clothH

  const phases = runs.phases
  const phaseIndexFor = (num: number) => Math.max(0, phases.findIndex(phase => phase.num === num))
  const dyeClass = (index: number) => `lm-dye--${index % 5}`

  let loggedKm = 0
  let paceSum = 0
  let paceCount = 0
  for (const session of runs.sessions) {
    if (session.isRest) continue
    const log = runs.logFor(session.date)
    if (!log) continue
    loggedKm += (log.distanceM ?? 0) / 1000
    const pace = paceSecondsPerKm(log)
    if (pace !== null) { paceSum += pace; paceCount += 1 }
  }
  const avgPace = paceCount > 0 ? Math.round(paceSum / paceCount) : null

  const zigTop = Array.from({ length: Math.floor(width / 8) }, (_, i) => `${i === 0 ? 'M' : 'L'}${i * 8} ${i % 2 === 0 ? top - 8 : top}`).join(' ')
  const zigBottom = Array.from({ length: Math.floor(width / 8) }, (_, i) => `${i === 0 ? 'M' : 'L'}${i * 8} ${i % 2 === 0 ? bottom + 8 : bottom}`).join(' ')

  const countable = runs.sessions.filter(session => !session.isRest)

  return (
    <figure className="lm-runner" aria-labelledby="lm-runner-caption">
      <div
        className="lm-runner__scroll"
        tabIndex={0}
        role="group"
        aria-label="Woven runner map. Scroll horizontally to see every week."
      >
        <svg
          className="lm-runner__svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`The Runner: ${runs.done} of ${runs.total} sessions woven, ${loggedKm.toFixed(1)} kilometres logged, ${runs.freeRuns.length} mending ${runs.freeRuns.length === 1 ? 'patch' : 'patches'}`}
        >
          <WeavePatterns uid={uid} />
          <path d={zigTop} className="lm-runner__selvedge" fill="none" />
          <path d={zigBottom} className="lm-runner__selvedge" fill="none" />
          <rect x="20" y={top} width={width - 40} height={clothH} rx="2" className="lm-runner__cloth" />
          {Array.from({ length: Math.floor((width - 40) / 14) }, (_, i) => (
            <line key={i} x1={26 + i * 14} y1={top + 2} x2={26 + i * 14} y2={bottom - 2} className="lm-runner__warp" />
          ))}

          {/* Phase dye bands */}
          {phases.map((phase, index) => {
            const x = padX + (phase.firstWeek - 1) * weekW
            const w = (phase.lastWeek - phase.firstWeek + 1) * weekW
            return (
              <g key={phase.num}>
                <rect
                  x={x + 3}
                  y={top + 2}
                  width={w - 6}
                  height={clothH - 4}
                  className={cx('lm-runner__band', dyeClass(index))}
                />
                <text x={x + 12} y="26" className={cx('lm-runner__phase', dyeClass(index))}>
                  {phase.num} · {phase.name}
                </text>
                <text x={x + 12} y="42" className="lm-runner__phase-sub">
                  Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total}
                </text>
              </g>
            )
          })}

          {/* Week blocks */}
          {Array.from({ length: totalWeeks }, (_, i) => {
            const week = i + 1
            const x = padX + i * weekW
            return (
              <g key={week}>
                {i > 0 ? (
                  <line x1={x} y1={top - 6} x2={x} y2={bottom + 14} className="lm-runner__weekline" />
                ) : null}
                {week === selectedWeek ? (
                  <rect
                    x={x + 4}
                    y={top - 10}
                    width={weekW - 8}
                    height={clothH + 28}
                    rx="4"
                    className="lm-runner__weekband"
                  />
                ) : null}
                <text
                  x={x + weekW / 2}
                  y={bottom + 34}
                  textAnchor="middle"
                  className={cx('lm-runner__weeklabel', week === selectedWeek && 'is-on')}
                >
                  W{week}
                </text>
              </g>
            )
          })}

          {/* Session picks */}
          {countable.map(session => {
            const log = runs.logFor(session.date)
            const done = runs.isDone(session.date)
            const phaseIdx = phaseIndexFor(session.phaseNum)
            const km = log?.distanceM ? log.distanceM / 1000 : session.km ?? 2
            const pickH = Math.max(18, Math.min(clothH - 28, 20 + km * 2.1))
            const centerX = padX + (session.weekNum - 1) * weekW + ((session.dayOfWeek - 0.5) / 7) * weekW
            const y = bottom - 12 - pickH
            const pickW = 14
            const pace = log ? paceSecondsPerKm(log) : null
            const density = pace === null ? 0 : pace <= 285 ? 4 : pace <= 345 ? 3 : pace <= 420 ? 2 : 1
            const offsets = density === 1 ? [0] : density === 2 ? [-2.6, 2.6] : density === 3 ? [-3.6, 0, 3.6] : [-4.6, -1.6, 1.6, 4.6]
            const label = `${DOW_SHORT[session.dayOfWeek - 1]} · ${session.title} · ${km.toFixed(1)} km · ${
              done ? `woven${pace !== null ? `, pace ${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')}/km` : ''}` : 'pending pick'
            }. ${done ? 'Edit' : 'Log'} run.`
            const activate = () => onLog(session)
            return (
              <g
                key={session.date}
                className={cx('lm-runpick', done && 'is-woven', !done && 'is-pending', dyeClass(phaseIdx))}
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={done}
                onClick={activate}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    activate()
                  }
                }}
              >
                <title>{label}</title>
                <rect x={centerX - 12} y={top + 2} width="24" height={clothH - 4} fill="transparent" />
                <rect className="lm-runpick__focus" x={centerX - 12} y={y - 6} width="24" height={pickH + 10} rx="5" fill="none" />
                {done ? (
                  <>
                    <rect x={centerX - pickW / 2} y={y} width={pickW} height={pickH} rx="2" className="lm-runpick__body" />
                    {Array.from({ length: Math.max(2, Math.floor(pickH / 14)) }, (_, i) => (
                      <line
                        key={i}
                        x1={centerX - pickW / 2 + 2}
                        y1={y + 8 + i * 13}
                        x2={centerX + pickW / 2 - 2}
                        y2={y + 8 + i * 13}
                        className="lm-runpick__weft"
                      />
                    ))}
                    {offsets.map(offset => (
                      <line
                        key={offset}
                        x1={centerX + offset}
                        y1={y + 3}
                        x2={centerX + offset}
                        y2={y + pickH - 3}
                        className="lm-runpick__pace"
                      />
                    ))}
                  </>
                ) : (
                  <>
                    <rect x={centerX - pickW / 2} y={y} width={pickW} height={pickH} rx="2" className="lm-runpick__float" />
                    <line x1={centerX} y1={y + 2} x2={centerX} y2={y + pickH - 2} className="lm-runpick__floatline" />
                  </>
                )}
                <line x1={centerX - 6} y1={bottom - 8} x2={centerX + 6} y2={bottom - 8} className="lm-runpick__anchor" />
              </g>
            )
          })}

          {/* Free runs as mending patches along the hem */}
          {runs.freeRuns.length > 0 ? (
            <g aria-hidden="true">
              <text x="26" y={bottom + 36} className="lm-runner__patchlabel">Mending</text>
              {runs.freeRuns.slice(0, 10).map((run, index) => {
                const x = 78 + index * 26
                return (
                  <g key={run.ref} transform={`translate(${x} ${bottom + 24})`} className={cx('lm-patch', `lm-patch--${index % 4}`)}>
                    <rect width="19" height="19" rx="1.5" className="lm-patch__cloth" />
                    <path d="M5 2v15M14 2v15M2 6h15M2 13h15" className="lm-patch__stitch" />
                  </g>
                )
              })}
              {runs.freeRuns.length > 10 ? (
                <text x={78 + 10 * 26} y={bottom + 38} className="lm-runner__patchlabel">+{runs.freeRuns.length - 10}</text>
              ) : null}
            </g>
          ) : null}
        </svg>
      </div>
      <figcaption id="lm-runner-caption" className="lm-runner__caption">
        <span><b>Dyed bands</b> = plan phase</span>
        <span><b>Pick height</b> = planned or logged km</span>
        <span><b>Pinstripes</b> = logged pace density ({avgPace ? `${Math.floor(avgPace / 60)}:${String(avgPace % 60).padStart(2, '0')}/km average — denser is quicker` : 'no pace logged yet'})</span>
        <span><b>Mending patches</b> = free runs ({runs.freeRuns.length})</span>
      </figcaption>
    </figure>
  )
}

export function FloatNote({ children }: { children: ReactNode }) {
  return <p className="lm-floatnote">{children}</p>
}
