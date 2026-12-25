/* eslint-disable react-refresh/only-export-components */
import { useId } from 'react'
import type { ExerciseType } from '../../types'
import type { ModeExercise, RunPlan } from '../data'
import type { ModeRunSession } from '../marathon'
import { paceSecondsPerKm } from '../../lib/runLogs'
import { DOW_SHORT, cx, fmt } from '../format'

// ─── Deterministic paper-cut garden visuals ───────────────────────────────────
// Every plant is drawn from the exercise itself: its id, type and primary
// muscle pick one of twelve species, its sets become leaf tiers, and a pending
// slot is a closed bud while a completed slot blooms. No images, no fonts,
// no randomness at render time.

export function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export interface PlantInfo {
  index: number
  name: string
  habit: string
  sway: number
}

const SPECIES: Array<{ name: string; habit: string; leaf: LeafKind }> = [
  { name: 'Allium', habit: 'Globe bloom', leaf: 'blade' },
  { name: 'Foxglove', habit: 'Bell spire', leaf: 'broad' },
  { name: 'Poppy', habit: 'Paper petals', leaf: 'serrated' },
  { name: 'Calendula', habit: 'Ray petals', leaf: 'broad' },
  { name: 'Lavender', habit: 'Scent spike', leaf: 'blade' },
  { name: 'Cabbage Rose', habit: 'Layered rosette', leaf: 'serrated' },
  { name: 'Tomato', habit: 'Vine & fruit', leaf: 'serrated' },
  { name: 'Fern', habit: 'Fiddlehead', leaf: 'frond' },
  { name: 'Daisy', habit: 'White rays', leaf: 'serrated' },
  { name: 'Tulip', habit: 'Cupped bloom', leaf: 'blade' },
  { name: 'Globe Thistle', habit: 'Spiked globe', leaf: 'needle' },
  { name: 'Rosemary', habit: 'Blue sprig', leaf: 'needle' },
]

export function plantInfo(exercise: ModeExercise): PlantInfo {
  const key = `${exercise.id}|${exercise.exerciseType}|${exercise.muscles[0] ?? exercise.muscleAreas[0] ?? 'soil'}`
  const seed = hashSeed(key)
  const index = seed % SPECIES.length
  return {
    index,
    name: SPECIES[index].name,
    habit: SPECIES[index].habit,
    sway: seed % 2 === 0 ? 1 : -1,
  }
}

type LeafKind = 'blade' | 'broad' | 'serrated' | 'frond' | 'needle'

interface Tone {
  petal: string
  deep: string
  centre: string
}

const TYPE_TONE: Record<ExerciseType, Tone> = {
  upper_body: { petal: 'var(--al-gold)', deep: 'var(--al-gold-deep)', centre: 'var(--al-soil-dark)' },
  lower_body: { petal: 'var(--al-terra)', deep: 'var(--al-terra-deep)', centre: 'var(--al-gold)' },
  core: { petal: 'var(--al-sage-light)', deep: 'var(--al-sage-deep)', centre: 'var(--al-gold)' },
  cardio: { petal: 'var(--al-rose)', deep: 'var(--al-rose-deep)', centre: 'var(--al-gold)' },
  full_body: { petal: 'var(--al-plum)', deep: 'var(--al-plum-deep)', centre: 'var(--al-gold)' },
  flexibility: { petal: 'var(--al-sky)', deep: 'var(--al-sky-deep)', centre: 'var(--al-gold)' },
  other: { petal: 'var(--al-oat)', deep: 'var(--al-soil-light)', centre: 'var(--al-gold)' },
}

export function plantTone(exercise: ModeExercise): Tone {
  return TYPE_TONE[exercise.exerciseType] ?? TYPE_TONE.other
}

function Leaf({ kind, x, y, dir, length, fill, deep }: {
  kind: LeafKind; x: number; y: number; dir: 1 | -1; length: number; fill: string; deep: string
}) {
  const transform = `translate(${x} ${y}) scale(${dir} 1)`
  if (kind === 'blade') {
    return (
      <path
        d={`M0 0 Q${length * 0.45} ${-length * 0.5} ${length} ${-length * 0.55} Q${length * 0.5} ${-length * 0.05} 0 0Z`}
        fill={fill}
        transform={transform}
      />
    )
  }
  if (kind === 'broad') {
    return (
      <path
        d={`M0 0 C${length * 0.3} ${-length * 0.7} ${length * 0.9} ${-length * 0.6} ${length} ${-length * 0.4} C${length * 0.8} ${-length * 0.1} ${length * 0.4} ${length * 0.05} 0 0Z`}
        fill={fill}
        stroke={deep}
        strokeWidth="0.8"
        transform={transform}
      />
    )
  }
  if (kind === 'serrated') {
    return (
      <path
        d={`M0 0 L${length * 0.25} ${-length * 0.38} L${length * 0.4} ${-length * 0.25} L${length * 0.6} ${-length * 0.58} L${length * 0.74} ${-length * 0.4} L${length} ${-length * 0.5} L${length * 0.7} ${-length * 0.08} L0 0Z`}
        fill={fill}
        transform={transform}
      />
    )
  }
  if (kind === 'needle') {
    return (
      <g transform={transform} stroke={fill} strokeWidth="1.6" strokeLinecap="round" fill="none">
        <path d={`M0 0 L${length} ${-length * 0.45}`} />
        <path d={`M${length * 0.25} ${-length * 0.12} l${length * 0.08} ${-length * 0.34}`} />
        <path d={`M${length * 0.5} ${-length * 0.22} l${length * 0.1} ${-length * 0.34}`} />
        <path d={`M${length * 0.75} ${-length * 0.33} l${length * 0.1} ${-length * 0.3}`} />
      </g>
    )
  }
  return (
    <g transform={transform} fill="none" stroke={fill} strokeWidth="1.8" strokeLinecap="round">
      <path d={`M0 0 Q${length * 0.5} ${-length * 0.55} ${length} ${-length * 0.7}`} />
      {[0.3, 0.5, 0.7, 0.85].map(t => (
        <path key={`u${t}`} d={`M${length * t} ${-length * t * 0.62} l${length * 0.12} ${-length * 0.22}`} />
      ))}
      {[0.4, 0.6, 0.8].map(t => (
        <path key={`d${t}`} d={`M${length * t} ${-length * t * 0.55} l${length * 0.08} ${length * 0.16}`} />
      ))}
    </g>
  )
}

function ring(count: number, render: (angle: number, index: number) => React.ReactNode) {
  return Array.from({ length: count }, (_, i) => render((i / count) * Math.PI * 2, i))
}

function Bloom({ species, x, y, done, tone, accent }: {
  species: number; x: number; y: number; done: boolean; tone: Tone; accent: string
}) {
  if (!done) {
    switch (species) {
      case 0: // Allium bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <ellipse rx="5" ry="8.5" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
            <path d="M0 7 l-4 5 M0 7 l0 6 M0 7 l4 5" stroke="var(--al-sage-deep)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </g>
        )
      case 1: // Foxglove bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <path d="M0 0 q5 1 5 6 q0 5 -5 10 q-5 -5 -5 -10 q0 -5 5 -6z" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
            <path d="M-3 -1 q3 -4 6 0" stroke="var(--al-sage-deep)" strokeWidth="1.4" fill="none" />
          </g>
        )
      case 2: // Poppy drooping bud
        return (
          <g className="al-bud">
            <path d={`M${x} ${y + 2} q7 -3 9 5`} stroke="var(--al-sage-deep)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            <ellipse cx={x + 9} cy={y + 8} rx="5" ry="7.5" transform={`rotate(28 ${x + 9} ${y + 8})`} fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
          </g>
        )
      case 3: // Calendula bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <ellipse rx="4.5" ry="8" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
            <path d="M-4 -2 L0 6 L4 -2 M-3 -5 L0 6 L3 -5" stroke="var(--al-sage-deep)" strokeWidth="1.3" fill="none" strokeLinecap="round" />
          </g>
        )
      case 4: // Lavender spike in bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <ellipse key={i} cx={i % 2 === 0 ? -2.4 : 2.4} cy={i * 3.4 - 16} rx="2.2" ry="3.2" fill={tone.petal} opacity={0.7} />
            ))}
          </g>
        )
      case 5: // Rose bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <circle r="6.5" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
            <path d="M0 -4 A4 4 0 1 1 -3.5 2 M0 -1 A1.6 1.6 0 1 0 1 1" stroke={tone.deep} strokeWidth="1.4" fill="none" strokeLinecap="round" />
          </g>
        )
      case 6: // Tomato buds + fruit
        return (
          <g className="al-bud">
            {[[-8, 30], [9, 22]].map(([dx, dy]) => (
              <circle key={dx} cx={x + dx} cy={y + dy} r="5" fill="var(--al-terra)" stroke="var(--al-terra-deep)" strokeWidth="1" />
            ))}
            {[[-5, -6], [4, -3], [0, 3]].map(([dx, dy]) => (
              <ellipse key={dx} cx={x + dx} cy={y + dy} rx="2.4" ry="3.2" fill="var(--al-gold)" stroke="var(--al-gold-deep)" strokeWidth="0.8" />
            ))}
          </g>
        )
      case 7: // Fern fiddlehead
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <path d="M0 6 C-2 -6 -12 -8 -12 0 C-12 6 -4 6 -4 1" stroke="var(--al-sage-deep)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
          </g>
        )
      case 8: // Daisy bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <circle r="5" fill="var(--al-sage)" stroke="var(--al-sage-deep)" strokeWidth="1" />
            <path d="M-4 -2 l-2 -4 M0 -5 l0 -4 M4 -2 l2 -4" stroke="var(--al-sage-deep)" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        )
      case 9: // Tulip bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            <path d="M-5 5 C-6 -5 -3 -15 0 -19 C3 -15 6 -5 5 5 C2 8 -2 8 -5 5Z" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
            <path d="M-5 5 Q0 9 5 5" stroke="var(--al-sage-deep)" strokeWidth="1.6" fill="none" />
          </g>
        )
      case 10: // Thistle bud
        return (
          <g transform={`translate(${x} ${y})`} className="al-bud">
            {ring(7, i => (
              <circle key={i} cx={Math.cos(i - Math.PI / 2) * 7.5} cy={Math.sin(i - Math.PI / 2) * 7.5} r="1.6" fill={tone.petal} />
            ))}
            <ellipse rx="5.5" ry="7.5" fill="var(--al-sage)" stroke="var(--al-sage-deep)" strokeWidth="1.2" />
          </g>
        )
      default: // Rosemary buds
        return (
          <g className="al-bud">
            {[[-5, -3], [4, -6], [0, 3]].map(([dx, dy]) => (
              <ellipse key={dx} cx={x + dx} cy={y + dy} rx="2" ry="3" fill={tone.petal} stroke={tone.deep} strokeWidth="0.8" />
            ))}
          </g>
        )
    }
  }

  switch (species) {
    case 0: // Allium
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {ring(7, (a, i) => (
            <circle key={i} cx={Math.cos(a) * 8} cy={Math.sin(a) * 8} r="4.6" fill={i % 2 === 0 ? tone.petal : tone.deep} />
          ))}
          <circle r="9" fill={tone.petal} />
          <circle r="4" fill={tone.centre} />
        </g>
      )
    case 1: // Foxglove
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {[0, 9, 18, 27].map((dy, i) => (
            <g key={dy} transform={`translate(${i % 2 === 0 ? -5 : 5} ${dy - 30})`}>
              <path d="M0 0 q5 1 5 6 q0 5 -5 10 q-5 -5 -5 -10 q0 -5 5 -6z" fill={i % 2 === 0 ? tone.petal : tone.deep} stroke={tone.deep} strokeWidth="0.8" />
              <circle cy="6.5" r="1.6" fill={tone.centre} />
            </g>
          ))}
        </g>
      )
    case 2: // Poppy
      return (
        <g transform={`translate(${x} ${y - 2})`} className="al-bloom">
          {[0, 45, 90, 135].map(a => (
            <ellipse key={a} rx="6" ry="10" transform={`rotate(${a}) translate(0 -7)`} fill={a % 90 === 0 ? tone.petal : tone.deep} opacity="0.94" />
          ))}
          <circle r="4.4" fill="var(--al-ink-soft)" />
          <circle r="1.6" fill={tone.centre} />
        </g>
      )
    case 3: // Calendula
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {ring(12, (a, i) => (
            <ellipse key={i} rx="2.3" ry="7.5" transform={`rotate(${(a * 180) / Math.PI}) translate(0 -8.5)`} fill={i % 2 === 0 ? tone.petal : tone.deep} />
          ))}
          <circle r="4.6" fill={tone.centre} />
          <circle r="2" fill={tone.deep} />
        </g>
      )
    case 4: // Lavender
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {Array.from({ length: 9 }, (_, i) => (
            <ellipse
              key={i}
              cx={i % 2 === 0 ? -3 : 3}
              cy={i * 3.2 - 24}
              rx="2.6"
              ry="3.8"
              fill={i % 3 === 0 ? tone.deep : tone.petal}
            />
          ))}
          <ellipse cy="2" rx="2.4" ry="3.4" fill={tone.petal} />
        </g>
      )
    case 5: // Cabbage Rose
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {ring(5, (a, i) => (
            <circle key={i} cx={Math.cos(a) * 5.5} cy={Math.sin(a) * 5.5} r="6.5" fill={tone.petal} stroke={tone.deep} strokeWidth="0.7" />
          ))}
          <circle r="8.5" fill={tone.deep} />
          <circle r="5.5" fill={tone.petal} />
          <path d="M0 -3 A3.5 3.5 0 1 1 -3 2" stroke={tone.deep} strokeWidth="1.5" fill="none" strokeLinecap="round" />
          <circle r="1.6" fill={tone.centre} />
        </g>
      )
    case 6: // Tomato flowers + fruit
      return (
        <g className="al-bloom">
          {[[-8, 30], [9, 22]].map(([dx, dy]) => (
            <circle key={dx} cx={x + dx} cy={y + dy} r="5.4" fill="var(--al-terra)" stroke="var(--al-terra-deep)" strokeWidth="1" />
          ))}
          {[[-5, -6], [4, -3], [0, 4]].map(([dx, dy]) => (
            <g key={dx} transform={`translate(${x + dx} ${y + dy})`}>
              {ring(5, (a, i) => (
                <circle key={i} cx={Math.cos(a) * 3.4} cy={Math.sin(a) * 3.4} r="2.2" fill={tone.petal} />
              ))}
              <circle r="2" fill={tone.centre} />
            </g>
          ))}
        </g>
      )
    case 7: // Fern fiddlehead unfurled
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          <path d="M0 8 C-1 -8 -14 -12 -15 -1 C-15 8 -4 8 -4 1 C-4 -3 0 -3 0 0" stroke="var(--al-sage-deep)" strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <path d="M0 8 C3 -6 13 -10 16 -2 C18 5 9 8 7 2" stroke="var(--al-sage)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </g>
      )
    case 8: // Daisy
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {ring(11, (a, i) => (
            <ellipse key={i} rx="2.4" ry="7.5" transform={`rotate(${(a * 180) / Math.PI}) translate(0 -8)`} fill="var(--al-daisy)" stroke={tone.deep} strokeWidth="0.7" />
          ))}
          <circle r="4.8" fill={tone.centre} />
          <circle r="2.2" fill={tone.deep} />
        </g>
      )
    case 9: // Tulip
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          <path d="M-9 2 C-10 -10 -6 -16 0 -19 C6 -16 10 -10 9 2 C5 8 -5 8 -9 2Z" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
          <path d="M-4 -15 C-2 -5 -2 2 0 7 C3 2 3 -6 4 -15 C1 -18 -1 -18 -4 -15Z" fill={tone.deep} opacity="0.85" />
        </g>
      )
    case 10: // Globe thistle
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {ring(14, (a, i) => (
            <line key={i} x1={Math.cos(a) * 7} y1={Math.sin(a) * 7} x2={Math.cos(a) * 13} y2={Math.sin(a) * 13} stroke={tone.deep} strokeWidth="1.6" strokeLinecap="round" />
          ))}
          <circle r="8.5" fill={tone.petal} stroke={tone.deep} strokeWidth="1" />
          <circle r="3.8" fill={tone.deep} />
          <circle r="1.5" fill={accent} />
        </g>
      )
    default: // Rosemary
      return (
        <g transform={`translate(${x} ${y})`} className="al-bloom">
          {[[-5, -4], [4, -7], [-1, 3], [6, 2]].map(([dx, dy]) => (
            <g key={dx} transform={`translate(${dx} ${dy})`}>
              <circle r="3.2" fill={tone.petal} stroke={tone.deep} strokeWidth="0.7" />
              <circle r="1" fill={tone.centre} />
            </g>
          ))}
        </g>
      )
  }
}

export function PlantArt({ exercise, sets, done }: { exercise: ModeExercise; sets: number; done: boolean }) {
  const info = plantInfo(exercise)
  const tone = plantTone(exercise)
  const species = SPECIES[info.index]
  const tierCount = Math.max(1, Math.min(6, Math.round(sets) || 1))
  const height = 40 + tierCount * 7
  const topY = 116 - height
  const bx = 50 + info.sway * 2
  const by = topY
  const leafFill = 'var(--al-sage)'
  const leafDeep = 'var(--al-sage-deep)'
  const leafCount = Math.max(tierCount, 3)

  return (
    <svg
      className={cx('al-plant-svg', done && 'is-bloom')}
      viewBox="0 0 100 130"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="50" cy="121" rx="27" ry="5" className="al-plant__soil" />
      {Array.from({ length: leafCount }, (_, tier) => {
        const t = tier / Math.max(1, leafCount - 1)
        const y = 116 - t * (height * 0.62)
        const dir: 1 | -1 = tier % 2 === 0 ? -1 : 1
        const len = 20 + ((info.index + tier * 3) % 9)
        return (
          <Leaf
            key={tier}
            kind={species.leaf}
            x={50 + dir * 1.5}
            y={y}
            dir={dir}
            length={len}
            fill={tier % 3 === 0 ? leafDeep : leafFill}
            deep={leafDeep}
          />
        )
      })}
      <path
        d={`M50 118 Q${50 + info.sway * 5} ${(118 + by) / 2} ${bx} ${by + 6}`}
        className="al-plant__stem"
        fill="none"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {info.index === 7 ? null : (
        <Leaf kind={species.leaf} x={bx} y={by + 10} dir={info.sway === 1 ? -1 : 1} length={16} fill={leafDeep} deep={leafDeep} />
      )}
      <Bloom
        species={info.index}
        x={bx}
        y={by + (info.index === 1 ? 24 : 0)}
        done={done}
        tone={tone}
        accent="var(--al-gold)"
      />
      {done ? (
        <g className="al-plant__spark" fill="var(--al-gold-deep)">
          <path d={`M${bx + 18} ${by - 12} l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6z`} />
          <path d={`M${bx - 21} ${by + 8} l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z`} opacity="0.7" />
        </g>
      ) : null}
    </svg>
  )
}

export function Pollinator() {
  return (
    <svg className="al-pollinator" viewBox="0 0 60 44" aria-hidden="true" focusable="false">
      <g className="al-pollinator__wings">
        <ellipse cx="26" cy="15" rx="11" ry="9" fill="var(--al-gold)" opacity="0.85" />
        <ellipse cx="39" cy="15" rx="11" ry="9" fill="var(--al-gold)" opacity="0.7" />
        <ellipse cx="27" cy="27" rx="8" ry="7" fill="var(--al-gold-deep)" opacity="0.75" />
        <ellipse cx="38" cy="27" rx="8" ry="7" fill="var(--al-gold-deep)" opacity="0.65" />
      </g>
      <ellipse cx="32" cy="22" rx="2.6" ry="10" fill="var(--al-ink-soft)" />
      <path d="M32 12 q-4 -6 -8 -6 M32 12 q4 -6 8 -6" stroke="var(--al-ink-soft)" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export function FallowBed() {
  return (
    <svg className="al-fallow" viewBox="0 0 140 90" aria-hidden="true" focusable="false">
      <path d="M14 58 Q70 42 126 58 L126 74 Q70 62 14 74Z" className="al-fallow__soil" />
      {[0, 1, 2].map(i => (
        <path key={i} d={`M22 ${60 + i * 5} Q70 ${47 + i * 5} 118 ${60 + i * 5}`} className="al-fallow__furrow" fill="none" />
      ))}
      <path d="M30 46 q4 -10 10 -12 M44 44 q2 -7 7 -8" className="al-fallow__weed" fill="none" strokeLinecap="round" />
    </svg>
  )
}

// ─── Watercourse ─────────────────────────────────────────────────────────────

export function Watercourse({ runs, selectedWeek, onLog }: {
  runs: RunPlan
  selectedWeek: number
  onLog: (session: ModeRunSession) => void
}) {
  const clipId = `al-water-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const totalWeeks = Math.max(1, runs.totalWeeks)
  const weekWidth = 116
  const padX = 52
  const height = 264
  const baseY = 136
  const countableSessions = runs.sessions.filter(session => !session.isRest)
  let loggedKm = 0
  let paceSum = 0
  let paceCount = 0
  for (const session of countableSessions) {
    const log = runs.logFor(session.date)
    if (!log) continue
    loggedKm += (log.distanceM ?? 0) / 1000
    const pace = paceSecondsPerKm(log)
    if (pace !== null) { paceSum += pace; paceCount += 1 }
  }
  const avgPace = paceCount > 0 ? Math.round(paceSum / paceCount) : null
  const amp = 15 + Math.min(24, loggedKm * 0.9)
  const yAt = (pos: number) => baseY + Math.sin((pos + 0.5) * 0.82) * amp + Math.sin((pos + 0.5) * 0.37 + 0.6) * 9
  const width = padX * 2 + totalWeeks * weekWidth
  const pct = runs.total > 0 ? runs.done / runs.total : 0
  const waterEnd = padX + pct * totalWeeks * weekWidth

  const samples: string[] = []
  for (let pos = 0; pos <= totalWeeks + 0.001; pos += 0.25) {
    const x = padX + pos * weekWidth
    const y = yAt(pos)
    samples.push(`${samples.length === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
  }
  const streamPath = samples.join(' ')

  const phaseTone = (index: number) => `al-zone--${index % 4}`

  return (
    <figure className="al-stream" aria-labelledby="al-stream-caption">
      <div className="al-stream__scroll" tabIndex={0} role="group" aria-label="Watercourse map, scroll horizontally to see every week">
        <svg className="al-stream__svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Watercourse: ${runs.done} of ${runs.total} sessions logged, ${loggedKm.toFixed(1)} km logged`}>
          <defs>
            <clipPath id={clipId}>
              <rect x="0" y="0" width={Math.max(0, waterEnd)} height={height} />
            </clipPath>
          </defs>
          {runs.phases.map((phase, index) => {
            const x = padX + (phase.firstWeek - 1) * weekWidth
            const w = (phase.lastWeek - phase.firstWeek + 1) * weekWidth
            return (
              <g key={phase.num}>
                <rect x={x + 4} y="18" width={w - 8} height={height - 40} rx="14" className={cx('al-zone', phaseTone(index))} />
                <text x={x + 16} y="36" className="al-zone__label">
                  {phase.num}. {phase.name} · wk {phase.firstWeek}–{phase.lastWeek}
                </text>
              </g>
            )
          })}
          {selectedWeek >= 1 && selectedWeek <= totalWeeks ? (
            <rect
              x={padX + (selectedWeek - 1) * weekWidth + 2}
              y="18"
              width={weekWidth - 4}
              height={height - 40}
              rx="14"
              className="al-stream__weekband"
            />
          ) : null}
          <path d={streamPath} className="al-stream__bed" fill="none" strokeWidth="36" strokeLinecap="round" strokeLinejoin="round" />
          <path d={streamPath} className="al-stream__bank" fill="none" strokeWidth="44" strokeLinecap="round" strokeLinejoin="round" />
          <g clipPath={`url(#${clipId})`}>
            <path d={streamPath} className="al-stream__water" fill="none" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" />
            <path d={streamPath} className="al-stream__glint" fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray="16 26" />
          </g>
          {Array.from({ length: totalWeeks }, (_, i) => {
            const week = i + 1
            const x = padX + (i + 0.5) * weekWidth
            return (
              <text key={week} x={x} y={height - 8} textAnchor="middle" className={cx('al-stream__tick', week === selectedWeek && 'is-on')}>
                W{week}
              </text>
            )
          })}
          {countableSessions.map(session => {
            const log = runs.logFor(session.date)
            const done = runs.isDone(session.date)
            const pos = (session.weekNum - 1) + (session.dayOfWeek - 0.5) / 7.5
            const x = padX + pos * weekWidth
            const y = yAt(pos) + ((session.dayOfWeek % 2 === 0) ? -4 : 4)
            const km = log?.distanceM ? log.distanceM / 1000 : session.km ?? 2
            const radius = 5 + Math.min(19, Math.sqrt(Math.max(0.5, km)) * 2.6)
            const pace = log ? paceSecondsPerKm(log) : null
            const rings = pace === null ? (done ? 1 : 0) : pace <= 285 ? 3 : pace <= 345 ? 2 : 1
            const label = km >= 10 ? String(Math.round(km)) : km.toFixed(km < 10 && km % 1 !== 0 ? 1 : 0)
            const description = `${DOW_SHORT[session.dayOfWeek - 1]} · ${session.title} · ${km.toFixed(1)} km · ${done ? 'logged' : 'not yet logged'}. Open run log.`
            return (
              <g
                key={session.date}
                transform={`translate(${x} ${y})`}
                className={cx('al-stone', done && 'is-done')}
                role="button"
                tabIndex={0}
                aria-label={description}
                onClick={() => onLog(session)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onLog(session)
                  }
                }}
              >
                <title>{description}</title>
                {documentRings(radius, rings).map(r => (
                  <circle key={r} r={r} className="al-stone__ripple" />
                ))}
                <circle r={radius} className={cx('al-stone__body', done && 'is-wet')} />
                {radius >= 10.5 ? <text className="al-stone__label" textAnchor="middle" dy="0.35em">{label}</text> : null}
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption id="al-stream-caption" className="al-stream__caption">
        <span><b>Stone size</b> = planned or logged kilometres</span>
        <span><b>Rings</b> = ripples from logged pace ({avgPace ? `${Math.floor(avgPace / 60)}:${String(avgPace % 60).padStart(2, '0')}/km average` : 'no pace logged yet'})</span>
        <span><b>Water</b> {runs.done === 0 ? 'waits for the first logged session' : `flows ${runs.pct}% of the way down the course`} · {loggedKm.toFixed(1)} km recorded{avgPace ? '' : ''}</span>
        <span className="al-stream__legend-dot" aria-hidden="true" />
      </figcaption>
    </figure>
  )
}

function documentRings(radius: number, rings: number): number[] {
  const out: number[] = []
  for (let i = 1; i <= rings; i++) out.push(radius + 3.5 + i * 4.5)
  return out
}

export function freeRunMeta(date: string, distanceM: number | null, durationS: number | null, pace: string): string {
  return [
    fmt(date, { weekday: 'short', day: 'numeric', month: 'short' }),
    distanceM !== null ? `${Math.round(distanceM / 100) / 10} km` : null,
    durationS !== null ? `${Math.round(durationS / 60)} min` : null,
    pace || null,
  ].filter(Boolean).join(' · ')
}
