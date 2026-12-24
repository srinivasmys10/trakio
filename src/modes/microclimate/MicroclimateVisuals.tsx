/* eslint-disable react-refresh/only-export-components */
import { useId, type ReactNode } from 'react'
import type { ExerciseType } from '../../types'
import type { DayNode, ModeExercise, RunPlan } from '../data'
import type { ModeRunSession } from '../marathon'
import { formatPace, paceSecondsPerKm } from '../../lib/runLogs'
import { DOW_SHORT, cx } from '../format'

// ─── Deterministic weather visuals ───────────────────────────────────────────
// A calm, editorial meteorology: every day is a pressure system. The planned
// dose sets the pressure and cloud cover; completing work raises the pressure
// and clears the sky. Everything is derived from real plan data, never random.

export function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export type SkyCondition = 'clear' | 'fair' | 'broken' | 'overcast' | 'front'
export type ModeView = 'forecast' | 'observed'

export const CONDITION_LABELS: Record<SkyCondition, string> = {
  clear: 'Open sky',
  fair: 'Fair-weather cloud',
  broken: 'Broken cloud',
  overcast: 'Overcast',
  front: 'Low-pressure front',
}

export interface DayWeather {
  plannedSets: number
  doneSets: number
  pendingSets: number
  /** Sets that drive the sky in this view: planned in forecast, pending in observed. */
  loadSets: number
  pressure: number
  cloud: number
  condition: SkyCondition
  conditionLabel: string
  /** 0..1 observed completion. */
  clearing: number
  hasPlan: boolean
  complete: boolean
  totalSlots: number
  doneSlots: number
}

export function weatherFor(day: DayNode, view: ModeView): DayWeather {
  const plannedSets = day.slots.reduce((sum, slot) => sum + slot.sets, 0)
  const rawDone = day.slots.reduce((sum, slot) => sum + (slot.done ? slot.sets : 0), 0)
  const doneSets = day.complete && plannedSets > 0 ? plannedSets : rawDone
  const pendingSets = Math.max(0, plannedSets - doneSets)
  const loadSets = view === 'forecast' ? plannedSets : pendingSets
  const hasPlan = plannedSets > 0
  const pressure = hasPlan ? Math.round(1024 - Math.min(32, loadSets * 1.6)) : 1025
  const cloud = hasPlan ? Math.max(0.05, Math.min(1, loadSets / 14)) : 0.03
  const condition: SkyCondition =
    cloud <= 0.16 ? 'clear' : cloud <= 0.36 ? 'fair' : cloud <= 0.62 ? 'broken' : cloud <= 0.82 ? 'overcast' : 'front'
  const clearing = plannedSets > 0 ? Math.min(1, doneSets / plannedSets) : 1
  return {
    plannedSets,
    doneSets,
    pendingSets,
    loadSets,
    pressure,
    cloud,
    condition,
    conditionLabel: CONDITION_LABELS[condition],
    clearing,
    hasPlan,
    complete: hasPlan && pendingSets === 0,
    totalSlots: day.slots.length,
    doneSlots: day.slots.filter(slot => slot.done).length,
  }
}

// ─── Weather glyph ───────────────────────────────────────────────────────────

function weatherGlyphContent(condition: SkyCondition): ReactNode {
  switch (condition) {
    case 'clear':
      return (
        <>
          <circle cx="24" cy="24" r="8.5" className="mc-glyph__sun" />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2
            return (
              <line
                key={i}
                x1={24 + Math.cos(a) * 13}
                y1={24 + Math.sin(a) * 13}
                x2={24 + Math.cos(a) * 18}
                y2={24 + Math.sin(a) * 18}
                className="mc-glyph__ray"
              />
            )
          })}
        </>
      )
    case 'fair':
      return (
        <>
          <g transform="translate(33 15)">
            <circle r="5.5" className="mc-glyph__sun" />
            {Array.from({ length: 6 }, (_, i) => {
              const a = (i / 6) * Math.PI * 2
              return (
                <line
                  key={i}
                  x1={Math.cos(a) * 8}
                  y1={Math.sin(a) * 8}
                  x2={Math.cos(a) * 12}
                  y2={Math.sin(a) * 12}
                  className="mc-glyph__ray"
                />
              )
            })}
          </g>
          <path
            transform="translate(2 10) scale(0.78)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-glyph__cloud"
          />
        </>
      )
    case 'broken':
      return (
        <>
          <g transform="translate(35 13)">
            <circle r="5" className="mc-glyph__sun" />
          </g>
          <path
            transform="translate(1 5) scale(0.94)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-glyph__cloud"
          />
        </>
      )
    case 'overcast':
      return (
        <>
          <path
            transform="translate(8 1) scale(0.68)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-glyph__cloud mc-glyph__cloud--back"
          />
          <path
            transform="translate(-1 10) scale(0.86)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-glyph__cloud"
          />
        </>
      )
    default:
      return (
        <>
          <path
            transform="translate(-2 3) scale(0.88)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-glyph__cloud mc-glyph__cloud--front"
          />
          <line x1="15" y1="38" x2="12" y2="44" className="mc-glyph__rain" />
          <line x1="24" y1="38" x2="21" y2="45" className="mc-glyph__rain" />
          <line x1="33" y1="38" x2="30" y2="44" className="mc-glyph__rain" />
        </>
      )
  }
}

export function WeatherGlyph({ condition, className }: { condition: SkyCondition; className?: string }) {
  return (
    <svg className={cx('mc-glyph', className)} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {weatherGlyphContent(condition)}
    </svg>
  )
}

// ─── Per-exercise weather-ish indicator ──────────────────────────────────────

export type TypeSymbol = 'wind' | 'ridge' | 'sun' | 'rain' | 'front' | 'mist' | 'cloud'

const TYPE_SYMBOL: Record<ExerciseType, { symbol: TypeSymbol; label: string }> = {
  upper_body: { symbol: 'wind', label: 'Wind' },
  lower_body: { symbol: 'ridge', label: 'Ridge' },
  core: { symbol: 'sun', label: 'Sun' },
  cardio: { symbol: 'rain', label: 'Rain' },
  full_body: { symbol: 'front', label: 'Front' },
  flexibility: { symbol: 'mist', label: 'Mist' },
  other: { symbol: 'cloud', label: 'Cloud' },
}

export function typeSymbol(exercise: ModeExercise): { symbol: TypeSymbol; label: string } {
  return TYPE_SYMBOL[exercise.exerciseType] ?? TYPE_SYMBOL.other
}

export function TypeGlyph({ exercise, className }: { exercise: ModeExercise; className?: string }) {
  const { symbol } = typeSymbol(exercise)
  return (
    <svg className={cx('mc-tglyph', `mc-tglyph--${symbol}`, className)} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {symbol === 'sun' ? (
        <>
          <circle cx="12" cy="12" r="4.4" fill="currentColor" />
          <path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M18.6 5.4l-1.8 1.8M7.2 16.8l-1.8 1.8" />
        </>
      ) : symbol === 'cloud' ? (
        <path d="M6.5 18.5h10.6a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.6-1.5 4.4 4.4 0 0 0-1.5 8.7Z" fill="currentColor" />
      ) : symbol === 'rain' ? (
        <>
          <path d="M6 13.5h11.6a3.2 3.2 0 0 0 .4-6.4 4.6 4.6 0 0 0-8.8-1.4A4 4 0 0 0 6 13.5Z" fill="currentColor" />
          <path d="M8 16.5l-1.4 4M12.2 16.5l-1.4 4M16.4 16.5l-1.4 4" />
        </>
      ) : symbol === 'wind' ? (
        <path d="M3 8.5h11a2.6 2.6 0 1 0-2.4-3.5M3 12.5h16a2.6 2.6 0 1 1-2.4 3.5M3 16.5h7.5a2.2 2.2 0 1 1-2 3" />
      ) : symbol === 'mist' ? (
        <path d="M4 8h16M6 12h12M3.5 16h17M7 20h10" />
      ) : symbol === 'ridge' ? (
        <>
          <path d="M2 19l6.2-10 4.2 5.6L16.4 6.5 22 19Z" fill="currentColor" opacity="0.85" />
          <circle cx="7.8" cy="6.2" r="2.2" fill="currentColor" />
        </>
      ) : (
        <>
          <path d="M2 15.5c4-5 8-5 12-1.5s7 2.5 9-.5" />
          <path d="M6.5 15.2l2 3.4 2-3.4ZM13 15.6l2 3.4 2-3.4Z" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  )
}

// ─── Pressure map (Today and Forecast day detail) ────────────────────────────

const RINGS = [50, 88, 130, 176, 226]

export function PressureMap({ weather, title, caption, variant = 'now' }: {
  weather: DayWeather
  title: string
  caption: string
  variant?: 'now' | 'forecast' | 'observed'
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const clearRatio = variant === 'forecast' ? 0 : weather.clearing
  const lowX = 212 - clearRatio * 86
  const lowY = 178 - clearRatio * 20
  const ringScale = 1 - clearRatio * 0.22
  const sunOpacity = !weather.hasPlan ? 0.95 : variant === 'forecast' ? 0.22 : 0.18 + weather.clearing * 0.82
  const cloudOpacity = weather.hasPlan ? Math.max(0.08, weather.cloud) : 0.05

  const frontPoints = Array.from({ length: 15 }, (_, i) => {
    const x = 16 + i * 46
    const y = 214 + Math.sin(x / 74 + 0.4) * 22 - (x / 640) * 26
    return { x, y }
  })
  const frontPath = frontPoints.map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')

  return (
    <figure className={cx('mc-map', `mc-map--${variant}`)}>
      <div className="mc-map__top">
        <div className="mc-map__reading">
          <span className="mc-map__eyebrow">{title}</span>
          <b>
            {weather.pressure} <small>hPa</small>
          </b>
        </div>
        <div className="mc-map__cond">
          <WeatherGlyph condition={weather.condition} />
          <span>
            <b>{weather.conditionLabel}</b>
            <small>
              {weather.hasPlan
                ? variant === 'forecast'
                  ? `${weather.plannedSets} sets planned · ${Math.round(weather.cloud * 100)}% cloud`
                  : `${weather.pendingSets} of ${weather.plannedSets} sets still clouded · ${Math.round(weather.cloud * 100)}% cloud`
                : 'Nothing planned · open sky'}
            </small>
          </span>
        </div>
      </div>
      <svg
        className="mc-map__svg"
        viewBox="0 0 640 268"
        role="img"
        aria-label={`Pressure map, ${title}: ${weather.pressure} hectopascals, ${weather.conditionLabel}, ${Math.round(weather.cloud * 100)} percent cloud cover, ${Math.round(weather.clearing * 100)} percent cleared`}
      >
        <defs>
          <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--mc-sky-start)" />
            <stop offset="100%" stopColor="var(--mc-sky-end)" />
          </linearGradient>
          <radialGradient id={`${uid}-low`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--mc-low)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--mc-low)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x="0" y="0" width="640" height="268" rx="18" fill={`url(#${uid}-sky)`} />
        <g className="mc-map__grid" aria-hidden="true">
          {[0, 1, 2, 3].map(i => (
            <line key={`h${i}`} x1="20" y1={54 + i * 56} x2="620" y2={54 + i * 56} />
          ))}
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <line key={`v${i}`} x1={60 + i * 90} y1="20" x2={60 + i * 90} y2="248" />
          ))}
        </g>
        <circle cx={lowX} cy={lowY} r={110 * ringScale} fill={`url(#${uid}-low)`} />
        {RINGS.map((r, i) => {
          const rx = r * 1.16 * ringScale
          const ry = r * 0.72 * ringScale
          const opacity = Math.max(0.1, (0.6 - i * 0.075) * (1 - clearRatio * 0.5))
          const lx = lowX + Math.cos(-0.62) * rx
          const ly = lowY + Math.sin(-0.62) * ry
          return (
            <g key={r} style={{ opacity }} className="mc-map__iso">
              <ellipse cx={lowX} cy={lowY} rx={rx} ry={ry} />
              {i < 4 ? (
                <text x={lx} y={ly} className="mc-map__iso-label">
                  {weather.pressure + i * 4}
                </text>
              ) : null}
            </g>
          )
        })}

        <g
          className="mc-map__front"
          transform={`translate(${(-clearRatio * 104).toFixed(1)} 0)`}
          style={{ opacity: 0.9 - clearRatio * 0.6 }}
          aria-hidden="true"
        >
          <path d={frontPath} fill="none" />
          {frontPoints.map((point, i) =>
            i % 2 === 0 ? (
              <path
                key={i}
                d={`M${point.x - 5} ${point.y - 3} L${point.x + 5} ${point.y - 3} L${point.x} ${point.y + 6}Z`}
                className="mc-map__front-tri"
              />
            ) : (
              <path
                key={i}
                d={`M${point.x - 5} ${point.y - 3} A5 5 0 0 1 ${point.x + 5} ${point.y - 3}`}
                className="mc-map__front-semi"
              />
            ),
          )}
        </g>

        <g
          className="mc-map__clouds"
          transform={`translate(${(-clearRatio * 54).toFixed(1)} 0)`}
          style={{ opacity: cloudOpacity }}
          aria-hidden="true"
        >
          <path
            transform="translate(238 58) scale(1.75)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-map__cloud"
          />
          <path
            transform="translate(386 104) scale(1.15)"
            d="M13 34 C7 34 4 29 6 24 C8 19 14 18 17 21 C19 12 31 11 34 20 C41 19 45 24 43 29 C42 32 39 34 35 34Z"
            className="mc-map__cloud mc-map__cloud--soft"
          />
        </g>

        <g className="mc-map__sun" transform="translate(512 88)" style={{ opacity: sunOpacity }} aria-hidden="true">
          <circle r="24" />
          {Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2
            return (
              <line
                key={i}
                x1={Math.cos(a) * 33}
                y1={Math.sin(a) * 33}
                x2={Math.cos(a) * 43}
                y2={Math.sin(a) * 43}
              />
            )
          })}
        </g>

        <g className="mc-map__low" style={{ opacity: Math.max(0, 1 - clearRatio * 1.15) }} transform={`translate(${lowX} ${lowY})`} aria-hidden="true">
          <circle r="15" />
          <text y="5.5" textAnchor="middle">L</text>
          <text y="29" textAnchor="middle" className="mc-map__marker-label">Low</text>
        </g>
        <g className="mc-map__high" transform="translate(560 58)" aria-hidden="true">
          <circle r="14" />
          <text y="5" textAnchor="middle">H</text>
          <text y="27" textAnchor="middle" className="mc-map__marker-label">High</text>
        </g>
      </svg>
      <figcaption className="mc-map__caption">
        {caption} <span className="mc-map__legend">Isobars label pressure in hPa; triangles and semicircles mark the front. Written readings are always given beside the map.</span>
      </figcaption>
    </figure>
  )
}

// ─── Field guide emblem ──────────────────────────────────────────────────────

const PLATE_PATTERNS = [
  'Cross-isobar ridge', 'Closed low', 'Zonal flow', 'Blocked high', 'Frontal trough', 'Coastal trough',
]
const PLATE_WINDS = ['Light air', 'Gentle breeze', 'Fresh breeze', 'Strong breeze', 'Near gale']
const PLATE_CONDITIONS: SkyCondition[] = ['clear', 'fair', 'broken', 'overcast', 'front']

export function fieldNote(exercise: ModeExercise) {
  const seed = hashSeed(`${exercise.id}|${exercise.exerciseType}|${exercise.muscles.join('|')}|${exercise.muscleAreas.join('|')}`)
  const condition = PLATE_CONDITIONS[seed % PLATE_CONDITIONS.length]
  return {
    seed,
    condition,
    symbolLabel: CONDITION_LABELS[condition],
    pattern: PLATE_PATTERNS[(seed >> 3) % PLATE_PATTERNS.length],
    wind: PLATE_WINDS[(seed >> 6) % PLATE_WINDS.length],
    pressure: 1004 + ((seed >> 9) % 24),
    plate: String(100 + (exercise.id % 900)).padStart(3, '0'),
  }
}

export function FieldEmblem({ exercise }: { exercise: ModeExercise }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const note = fieldNote(exercise)
  const seed = note.seed
  const centerX = 46 + ((seed % 9) - 4)
  const centerY = 45 + (((seed >> 4) % 9) - 4)
  const rotation = (seed % 66) - 33
  const ringCount = 3 + (seed % 2)

  return (
    <svg className="mc-emblem" viewBox="0 0 92 92" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${uid}-wash`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--mc-high)" stopOpacity="0.4" />
          <stop offset="100%" stopColor="var(--mc-high)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="88" height="88" rx="14" className="mc-emblem__plate" />
      <circle cx={centerX} cy={centerY} r="42" fill={`url(#${uid}-wash)`} />
      <g transform={`rotate(${rotation} ${centerX} ${centerY})`} className="mc-emblem__iso">
        {Array.from({ length: ringCount }, (_, i) => {
          const rx = 15 + i * 9.5 + (seed % 4)
          const ry = rx * (0.62 + (i % 2) * 0.09)
          return <ellipse key={i} cx={centerX} cy={centerY} rx={rx} ry={ry} className={cx(i === 0 && 'is-strong')} />
        })}
      </g>
      <g transform="translate(33 31) scale(0.56)">{weatherGlyphContent(note.condition)}</g>
      <text x="9" y="84" className="mc-emblem__stamp">PL. {note.plate}</text>
    </svg>
  )
}

// ─── Weather Track (running) ─────────────────────────────────────────────────

export function trackStats(runs: RunPlan) {
  let loggedKm = 0
  let plannedKm = 0
  let paceSum = 0
  let paceCount = 0
  for (const session of runs.sessions) {
    if (session.isRest) continue
    plannedKm += session.km ?? 0
    const log = runs.logFor(session.date)
    if (!log) continue
    loggedKm += (log.distanceM ?? 0) / 1000
    const pace = paceSecondsPerKm(log)
    if (pace !== null) { paceSum += pace; paceCount += 1 }
  }
  return {
    loggedKm,
    plannedKm,
    avgPace: paceCount > 0 ? Math.round(paceSum / paceCount) : null,
    paceCount,
  }
}

export function DistanceGauge({ runs }: { runs: RunPlan }) {
  const stats = trackStats(runs)
  const pct = stats.plannedKm > 0 ? Math.min(100, Math.round((stats.loggedKm / stats.plannedKm) * 100)) : 0
  return (
    <figure className="mc-gauge">
      <div className="mc-gauge__head">
        <span className="mc-gauge__label">Distance gauge</span>
        <b>
          {stats.loggedKm.toFixed(1)} <small>/ {stats.plannedKm.toFixed(1)} km</small>
        </b>
      </div>
      <div
        className="mc-gauge__tube"
        role="progressbar"
        aria-label="Distance gauge: logged kilometres against the planned total"
        aria-valuemin={0}
        aria-valuemax={Math.max(1, Math.round(stats.plannedKm))}
        aria-valuenow={Math.round(stats.loggedKm)}
        aria-valuetext={`${stats.loggedKm.toFixed(1)} of ${stats.plannedKm.toFixed(1)} planned kilometres logged, ${pct} percent`}
      >
        <i style={{ width: `${pct}%` }} />
        {[25, 50, 75].map(tick => (
          <span key={tick} className="mc-gauge__tick" style={{ left: `${tick}%` }} aria-hidden="true" />
        ))}
      </div>
      <div className="mc-gauge__scale" aria-hidden="true">
        <span>0</span>
        <span>{(stats.plannedKm * 0.25).toFixed(0)}</span>
        <span>{(stats.plannedKm * 0.5).toFixed(0)}</span>
        <span>{(stats.plannedKm * 0.75).toFixed(0)}</span>
        <span>{stats.plannedKm.toFixed(0)} km</span>
      </div>
      <figcaption className="mc-gauge__caption">
        The gauge fills with every logged kilometre ({pct}% of the plan).
        {stats.avgPace ? ` Average logged pace ${formatPace(stats.avgPace)}.` : ' No pace logged yet — wind barbs appear once you log distance and time.'}
      </figcaption>
    </figure>
  )
}

export function WeatherTrack({ runs, selectedWeek, onLog }: {
  runs: RunPlan
  selectedWeek: number
  onLog: (session: ModeRunSession) => void
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const totalWeeks = Math.max(1, runs.totalWeeks)
  const weekW = 138
  const padX = 56
  const width = padX * 2 + totalWeeks * weekW
  const height = 268
  const zoneTop = 50
  const zoneBottom = 214
  const frontY = (pos: number) => 136 + Math.sin(pos * 0.72 + 0.4) * 20

  const phases = runs.phases
  const zoneFor = (num: number) => Math.max(0, phases.findIndex(phase => phase.num === num))
  const phaseClass = (index: number) => `mc-climate--${index % 5}`

  const frontSamples: string[] = []
  for (let pos = 0; pos <= totalWeeks + 0.001; pos += 0.25) {
    const x = padX + pos * weekW
    const y = frontY(pos)
    frontSamples.push(`${frontSamples.length === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
  }
  const frontPath = frontSamples.join(' ')
  const countable = runs.sessions.filter(session => !session.isRest)
  const stats = trackStats(runs)

  return (
    <figure className="mc-track" aria-labelledby="mc-track-caption">
      <div
        className="mc-track__scroll"
        tabIndex={0}
        role="group"
        aria-label="Weather Track map. Scroll horizontally to see every week and climate zone."
      >
        <svg
          className="mc-track__svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`Weather Track: ${runs.done} of ${runs.total} sessions logged, ${stats.loggedKm.toFixed(1)} kilometres logged along the moving front`}
        >
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--mc-sky-start)" />
              <stop offset="100%" stopColor="var(--mc-sky-end)" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width={width} height={height} fill={`url(#${uid}-bg)`} />
          <rect x="8" y={zoneTop - 8} width={width - 16} height={zoneBottom - zoneTop + 16} rx="16" className="mc-track__panel" />

          {/* Climate zones */}
          {phases.map((phase, index) => {
            const x = padX + (phase.firstWeek - 1) * weekW
            const w = (phase.lastWeek - phase.firstWeek + 1) * weekW
            return (
              <g key={phase.num} className={phaseClass(index)}>
                <rect x={x + 4} y={zoneTop} width={w - 8} height={zoneBottom - zoneTop} rx="12" className="mc-track__zone" />
                <text x={x + 16} y={zoneTop + 22} className="mc-track__zone-name">
                  Zone {phase.num} · {phase.name}
                </text>
                <text x={x + 16} y={zoneTop + 37} className="mc-track__zone-sub">
                  Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total} logged
                </text>
                {[0, 1, 2].map(i => (
                  <path
                    key={i}
                    d={`M${x + 34 + i * 26} ${zoneBottom - 190 + i * 34} q${40} -26 ${92} 0`}
                    className="mc-track__iso"
                    fill="none"
                  />
                ))}
              </g>
            )
          })}

          {/* Week dividers and selected week */}
          {Array.from({ length: totalWeeks }, (_, i) => {
            const week = i + 1
            const x = padX + i * weekW
            return (
              <g key={week}>
                {i > 0 ? <line x1={x} y1={zoneTop + 4} x2={x} y2={zoneBottom - 4} className="mc-track__weekline" /> : null}
                {week === selectedWeek ? (
                  <rect
                    x={x + 5}
                    y={zoneTop + 4}
                    width={weekW - 10}
                    height={zoneBottom - zoneTop - 8}
                    rx="10"
                    className="mc-track__weekband"
                  />
                ) : null}
                <text
                  x={x + weekW / 2}
                  y={zoneBottom + 28}
                  textAnchor="middle"
                  className={cx('mc-track__weeklabel', week === selectedWeek && 'is-on')}
                >
                  W{week}
                </text>
              </g>
            )
          })}

          {/* Moving front path */}
          <path d={frontPath} className="mc-track__front" fill="none" />

          {/* Sessions as cells along the front */}
          {countable.map(session => {
            const log = runs.logFor(session.date)
            const done = runs.isDone(session.date)
            const zoneIdx = zoneFor(session.phaseNum)
            const km = log?.distanceM ? log.distanceM / 1000 : session.km ?? 2
            const radius = 5 + Math.min(9, Math.sqrt(Math.max(0.4, km)) * 1.7)
            const pos = (session.weekNum - 1) + (session.dayOfWeek - 0.5) / 7
            const cellX = padX + pos * weekW
            const cellY = frontY(pos) + (session.dayOfWeek % 2 === 0 ? 21 : -21)
            const pace = log ? paceSecondsPerKm(log) : null
            const barbs = pace === null ? 0 : pace <= 285 ? 4 : pace <= 330 ? 3 : pace <= 390 ? 2 : 1
            const barbStartX = cellX
            const barbStartY = cellY - radius - 1
            const barbEndX = cellX + 9
            const barbEndY = cellY - radius - 14
            const label = `${DOW_SHORT[session.dayOfWeek - 1]} · ${session.title} · ${km.toFixed(1)} km · ${
              done
                ? `logged${pace !== null ? `, ${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')}/km, ${barbs} wind barb${barbs === 1 ? '' : 's'}` : ''}`
                : 'not yet logged'
            }. ${done ? 'Edit' : 'Log'} run.`
            const activate = () => onLog(session)
            return (
              <g
                key={session.date}
                className={cx('mc-cell', done && 'is-done', phaseClass(zoneIdx))}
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
                <circle cx={cellX} cy={cellY} r={radius + 7} fill="transparent" />
                <circle cx={cellX} cy={cellY} r={radius + 4} className="mc-cell__focus" fill="none" />
                <circle cx={cellX} cy={cellY} r={radius} className="mc-cell__body" />
                {radius >= 9.5 ? (
                  <text x={cellX} y={cellY + 3} textAnchor="middle" className="mc-cell__value">
                    {km >= 10 ? Math.round(km) : Math.round(km * 10) / 10}
                  </text>
                ) : null}
                {done && barbs > 0 ? (
                  <g className="mc-cell__barb" aria-hidden="true">
                    <line x1={barbStartX} y1={barbStartY} x2={barbEndX} y2={barbEndY} />
                    {Array.from({ length: barbs }, (_, i) => {
                      const t = 0.34 + i * (0.5 / Math.max(1, barbs))
                      const bx = barbStartX + (barbEndX - barbStartX) * t
                      const by = barbStartY + (barbEndY - barbStartY) * t
                      return <line key={i} x1={bx} y1={by} x2={bx + 6} y2={by + 3.4} />
                    })}
                  </g>
                ) : null}
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption id="mc-track-caption" className="mc-track__caption">
        <span><b>Climate zones</b> = plan phases</span>
        <span><b>Moving front</b> = progression through the plan</span>
        <span><b>Cells</b> = sessions; size = planned or logged km; filled = logged</span>
        <span><b>Wind barbs</b> = logged pace density — more barbs is quicker ({stats.avgPace ? `${formatPace(stats.avgPace)}/km average` : 'no pace logged yet'})</span>
        <span><b>Written reading</b>: {runs.done} of {runs.total} sessions logged · {stats.loggedKm.toFixed(1)} km</span>
      </figcaption>
    </figure>
  )
}
