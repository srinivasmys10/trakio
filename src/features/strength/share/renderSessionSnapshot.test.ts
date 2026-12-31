import { describe, expect, it } from 'vitest'
import type { StrengthSession, StrengthSet } from '../../../types'
import {
  SESSION_SNAPSHOT_THEMES, buildSessionSnapshotModel, drawSessionSnapshot, layoutSessionSnapshot,
  renderSessionSnapshotImage, sessionSnapshotAlt, sessionSnapshotFileName, sessionSnapshotPixelRatio,
  sessionSnapshotText, wrapSessionText, type SessionSnapshotCtx,
} from './renderSessionSnapshot'

function makeSet(index: number, overrides: Partial<StrengthSet> = {}): StrengthSet {
  return {
    id: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    position: index,
    reps: 8,
    weightKg: 60,
    setKind: 'working',
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    repsLeft: null,
    repsRight: null,
    note: null,
    ...overrides,
  }
}

function makeSession(overrides: Partial<StrengthSession> = {}): StrengthSession {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    name: 'Push Day',
    notes: 'Private session note',
    startedAt: '2026-12-30T18:00:00.000Z',
    endedAt: '2026-12-30T18:45:00.000Z',
    durationSec: 2700,
    timezone: 'UTC',
    localDate: '2026-12-30',
    isDeload: false,
    source: 'manual',
    sourceUid: null,
    clientUpdatedAt: '2026-12-30T18:46:00.000Z',
    exercises: [{
      id: '30000000-0000-4000-8000-000000000001',
      exerciseId: 10,
      exerciseName: 'Bench Press',
      position: 0,
      notes: 'Private exercise note',
      restSec: 120,
      sets: [
        makeSet(1, { reps: 10, weightKg: 40, setKind: 'warmup' }),
        makeSet(2, { reps: 8, weightKg: 60 }),
        makeSet(3, { reps: 6, weightKg: 70, rpe: 8 }),
      ],
    }, {
      id: '30000000-0000-4000-8000-000000000002',
      exerciseId: 11,
      exerciseName: 'Pull-up',
      position: 1,
      notes: null,
      restSec: null,
      sets: [makeSet(4, { reps: 10, weightKg: null })],
    }],
    ...overrides,
  }
}

function fakeCtx(width = Infinity, height = Infinity) {
  const out = {
    ctx: null as unknown as SessionSnapshotCtx,
    texts: [] as { text: string; x: number; y: number; color: string; font: string }[],
    bad: [] as string[],
  }
  const state: Record<string, unknown> = { font: '10px sans-serif', fillStyle: '#000' }
  const check = (name: string, ...numbers: number[]) => {
    if (numbers.some(value => !Number.isFinite(value))) out.bad.push(`${name}(${numbers.join(', ')})`)
  }
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  const ctx = {
    get font() { return state.font as string }, set font(value: string) { state.font = value },
    get fillStyle() { return state.fillStyle as string }, set fillStyle(value: string) { state.fillStyle = value },
    strokeStyle: '#000', lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    measureText: (text: string) => ({ width: text.length * size() * 0.55 }),
    fillText: (text: string, x: number, y: number) => {
      check('fillText', x, y)
      if (x < 0 || x > width || y < 0 || y > height) out.bad.push(`text out of bounds: "${text}" at ${x},${y}`)
      out.texts.push({ text, x, y, color: String(state.fillStyle), font: String(state.font) })
    },
    fillRect: (x: number, y: number, w: number, h: number) => check('fillRect', x, y, w, h),
    moveTo: (x: number, y: number) => check('moveTo', x, y),
    lineTo: (x: number, y: number) => check('lineTo', x, y),
    arcTo: (a: number, b: number, c: number, d: number, r: number) => check('arcTo', a, b, c, d, r),
    beginPath: () => {}, closePath: () => {}, stroke: () => {}, fill: () => {}, save: () => {}, restore: () => {},
    clip: () => {}, setLineDash: () => {}, setTransform: () => {}, drawImage: () => {},
  }
  out.ctx = ctx as unknown as SessionSnapshotCtx
  return out
}

describe('session snapshot model and privacy', () => {
  it('summarises the session and omits notes unless explicitly included', () => {
    const session = makeSession()
    const model = buildSessionSnapshotModel(session, { units: 'metric' })
    expect(model.title).toBe('Push Day')
    expect(model.metrics.map(metric => metric.label)).toEqual(['Exercises', 'Working sets', 'Volume', 'Duration'])
    expect(model.metrics[0].value).toBe('2')
    expect(model.metrics[1].value).toBe('3')
    expect(model.metrics[2].value).toBe('900 kg')
    expect(model.metrics[3].value).toBe('45m 00s')
    expect(model.exercises[0].sets).toEqual(['Warm-up · 10 × 40 kg', '8 × 60 kg', '6 × 70 kg · RPE 8'])
    expect(model.exercises[0].notes).toBeNull()
    expect(model.sessionNotes).toBeNull()
    expect(model.exercises[1].sets).toEqual(['10 reps'])
    expect(sessionSnapshotText(model)).not.toMatch(/Private/)

    const withNotes = buildSessionSnapshotModel(session, { units: 'metric', includeNotes: true })
    expect(withNotes.exercises[0].notes).toBe('Private exercise note')
    expect(withNotes.sessionNotes).toBe('Private session note')
    expect(sessionSnapshotText(withNotes)).toMatch(/Private session note/)
    // No bodyweight/health fields ever enter the model.
    expect(JSON.stringify(withNotes)).not.toMatch(/bodyweight|bodyWeight|heartRate|health/i)
  })

  it('formats imperial weights and PR badges', () => {
    const model = buildSessionSnapshotModel(makeSession(), {
      units: 'imperial',
      prExerciseIds: new Set([10]),
    })
    expect(model.exercises[0].pr).toBe(true)
    expect(model.exercises[0].sets[1]).toMatch(/lb/)
    expect(model.exercises[1].pr).toBe(false)
    expect(sessionSnapshotAlt(model)).toMatch(/Workout summary image: Push Day/)
  })

  it('bounds long sessions to a readable card', () => {
    const exercises = Array.from({ length: 20 }, (_, exerciseIndex) => ({
      id: `30000000-0000-4000-8000-${String(exerciseIndex + 1).padStart(12, '0')}`,
      exerciseId: exerciseIndex + 1,
      exerciseName: `Exercise ${exerciseIndex + 1}`,
      position: exerciseIndex,
      notes: null,
      restSec: null,
      sets: Array.from({ length: 15 }, (_, setIndex) =>
        makeSet(setIndex + 1, { id: `40000000-0000-4000-8000-${String(exerciseIndex * 100 + setIndex).padStart(12, '0')}` })),
    }))
    const model = buildSessionSnapshotModel(makeSession({ exercises }), { units: 'metric' })
    expect(model.exercises).toHaveLength(12)
    expect(model.hiddenExerciseCount).toBe(8)
    expect(model.exercises[0].sets).toHaveLength(10)
    expect(model.exercises[0].truncatedSets).toBe(true)
  })

  it('builds a safe file name', () => {
    expect(sessionSnapshotFileName(makeSession())).toBe('trakio-workout-2026-12-30-Push-Day.png')
    expect(sessionSnapshotFileName(makeSession({ name: '!!!', localDate: 'bad' }))).toBe('trakio-workout-workout-workout.png')
  })
})

describe('session snapshot layout and drawing', () => {
  it('wraps text and lower pixel ratios for tall cards', () => {
    const { ctx } = fakeCtx()
    ctx.font = '400 10px x'
    expect(wrapSessionText(ctx, 'one two three four', 60, 10)).toEqual(['one two', 'three four'])
    expect(wrapSessionText(ctx, 'word '.repeat(40), 60, 2)[1].endsWith('…')).toBe(true)
    expect(sessionSnapshotPixelRatio(2000, 3)).toBe(2)
    expect(sessionSnapshotPixelRatio(2000, 1)).toBe(1)
    expect(sessionSnapshotPixelRatio(Number.NaN, Number.NaN)).toBe(1)
    expect(sessionSnapshotPixelRatio(40_000, 2)).toBe(0.4)
  })

  it('keeps every coordinate finite and inside the image, including long content', () => {
    const session = makeSession({
      name: 'A very long workout name that must wrap onto a second line and then some',
      notes: 'Session note '.repeat(120),
      exercises: [{
        ...makeSession().exercises[0],
        notes: 'Exercise note '.repeat(80),
        sets: Array.from({ length: 10 }, (_, index) => makeSet(index + 1, { reps: 8, weightKg: 62.5 })),
      }, ...makeSession().exercises.slice(1)],
    })
    const model = buildSessionSnapshotModel(session, { units: 'metric', includeNotes: true })
    const measure = fakeCtx()
    const layout = layoutSessionSnapshot(measure.ctx, model)
    expect(layout.height).toBeGreaterThan(0)
    expect(sessionSnapshotPixelRatio(layout.height, 3) * layout.height * 1080).toBeLessThanOrEqual(16_000_000)
    const canvas = fakeCtx(layout.width, layout.height)
    drawSessionSnapshot(canvas.ctx, model, layout, SESSION_SNAPSHOT_THEMES.dark)
    expect(canvas.bad).toEqual([])
    const all = canvas.texts.map(item => item.text)
    expect(all).toContain('Made with Trakio')
    expect(all).toContain('TRAKIO')
    expect(all.some(text => text.startsWith('A VERY LONG WORKOUT NAME'))).toBe(true)
    expect(all).toContain('WORKOUT')
    const footer = canvas.texts.find(item => item.text === 'Made with Trakio')
    expect(footer?.color).toBe('#b9f94f')
  })

  it('draws empty sessions and the light palette without errors', () => {
    const model = buildSessionSnapshotModel(makeSession({ exercises: [] }), { units: 'metric' })
    const canvas = fakeCtx()
    const layout = layoutSessionSnapshot(canvas.ctx, model)
    drawSessionSnapshot(canvas.ctx, model, layout, SESSION_SNAPSHOT_THEMES.light)
    expect(canvas.bad).toEqual([])
    const all = canvas.texts.map(item => item.text)
    expect(all).toContain('No exercises recorded.')
    expect(canvas.texts.find(item => item.text === 'Made with Trakio')?.color).toBe('#2f7a00')
  })

  it('requires a DOM canvas to render the PNG (unit tests do not claim native rendering)', async () => {
    const model = buildSessionSnapshotModel(makeSession(), { units: 'metric' })
    await expect(renderSessionSnapshotImage(model, SESSION_SNAPSHOT_THEMES.dark)).rejects.toThrow()
  })
})
