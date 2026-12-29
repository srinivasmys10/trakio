import { useId, type ReactNode } from 'react'
import { cx } from '../format'
import type { GaugeWeekPlan } from './useGaugeWeek'
import { GAUGE_FACTORS, type GaugeLevel, type GaugeVerdict } from './model'

// ─── Dial ───────────────────────────────────────────────────────────────────

function polar(score: number, radius: number): { x: number; y: number } {
  const angle = Math.PI - (Math.min(100, Math.max(0, score)) / 100) * Math.PI
  return { x: 130 + Math.cos(angle) * radius, y: 126 - Math.sin(angle) * radius }
}

function arcPath(startScore: number, endScore: number, radius: number): string {
  const start = polar(startScore, radius)
  const end = polar(endScore, radius)
  return `M${start.x.toFixed(1)} ${start.y.toFixed(1)} A${radius} ${radius} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`
}

const DIAL_ZONES = [
  { tone: 'red', from: 0, to: 29 },
  { tone: 'coral', from: 31, to: 45 },
  { tone: 'amber', from: 47, to: 64 },
  { tone: 'green', from: 66, to: 100 },
] as const

export function GaugeDial({ score, caption, tone, emptyCaption }: {
  score: number | null
  caption: string
  tone: VerdictTraitTone
  emptyCaption: string
}) {
  const needle = score !== null ? polar(score, 88) : null
  const ticks = Array.from({ length: 21 }, (_, index) => index * 5)
  return (
    <div className={cx('gg-dial', score === null && 'is-empty', `gg-dial--${tone}`)}>
      <svg
        viewBox="0 0 260 204"
        role="img"
        aria-label={score === null ? `${caption}: ${emptyCaption}` : `${caption}: ${score} out of 100`}
      >
        <path d="M20 126a110 110 0 0 1 220 0" className="gg-dial__track" />
        {DIAL_ZONES.map(zone => (
          <path
            key={zone.tone}
            d={arcPath(zone.from, zone.to, 98)}
            className={`gg-dial__zone gg-dial__zone--${zone.tone}`}
          />
        ))}
        {ticks.map(tick => {
          const outer = polar(tick, 114)
          const inner = polar(tick, tick % 25 === 0 ? 106 : 110)
          return (
            <line
              key={tick}
              x1={outer.x.toFixed(1)} y1={outer.y.toFixed(1)}
              x2={inner.x.toFixed(1)} y2={inner.y.toFixed(1)}
              className={cx('gg-dial__tick', tick % 25 === 0 && 'is-major')}
            />
          )
        })}
        {[0, 25, 50, 75, 100].map(value => {
          const point = polar(value, 122)
          return (
            <text key={value} x={point.x.toFixed(1)} y={(point.y + 3).toFixed(1)} textAnchor="middle" className="gg-dial__num">
              {value}
            </text>
          )
        })}
        {needle ? (
          <>
            <line x1="130" y1="126" x2={needle.x.toFixed(1)} y2={needle.y.toFixed(1)} className="gg-dial__needle" />
            <circle cx="130" cy="126" r="7" className="gg-dial__hub" />
            <circle cx="130" cy="126" r="2.6" className="gg-dial__pin" />
          </>
        ) : (
          <circle cx="130" cy="126" r="7" className="gg-dial__hub gg-dial__hub--empty" />
        )}
        <text x="130" y="174" textAnchor="middle" className="gg-dial__score">
          {score ?? '—'}
        </text>
        <text x="130" y="193" textAnchor="middle" className="gg-dial__cap">
          {score === null ? emptyCaption : caption}
        </text>
      </svg>
    </div>
  )
}

type VerdictTraitTone = GaugeVerdict['tone']

// ─── Small shared pieces ─────────────────────────────────────────────────────

export function FactorRow({ factor, value, onPick, disabled }: {
  factor: (typeof GAUGE_FACTORS)[number]
  value: GaugeLevel | undefined
  onPick: (value: GaugeLevel) => void
  disabled?: boolean
}) {
  const labelId = useId()
  return (
    <div className="gg-factor" role="group" aria-labelledby={labelId}>
      <div className="gg-factor__head">
        <span id={labelId} className="gg-factor__label">{factor.label}</span>
        <span className="gg-factor__q">{factor.question}</span>
      </div>
      <div className="gg-factor__options">
        {factor.options.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={cx('gg-choice', value === option.value && 'is-on')}
            onClick={() => onPick(option.value)}
            disabled={disabled}
          >
            <span className="gg-choice__n" aria-hidden="true">{option.value}</span>
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function PlanState({ week, onRetry, children }: {
  week: GaugeWeekPlan
  onRetry?: () => void
  children: ReactNode
}) {
  if (week.week.isError) {
    return (
      <div className="gg-state gg-state--error" role="alert">
        <p>{week.week.error}</p>
        <button type="button" className="gg-btn gg-btn--quiet" onClick={onRetry ?? week.week.refetch}>Try again</button>
      </div>
    )
  }
  return <>{children}</>
}

