import type { SnapshotCtx } from './renderSnapshot'

/** A Canvas 2D stand-in that records text and checks every coordinate (tests). */
export interface FakeCanvas {
  ctx: SnapshotCtx
  texts: { text: string; x: number; y: number; font: string; color: string }[]
  images: number
  bad: string[]
}

export function fakeCanvas(width = Infinity, height = Infinity): FakeCanvas {
  const out: FakeCanvas = { ctx: null as unknown as SnapshotCtx, texts: [], images: 0, bad: [] }
  const state: Record<string, unknown> = { font: '10px sans-serif', fillStyle: '#000' }
  const check = (name: string, ...n: number[]) => {
    if (n.some(v => !Number.isFinite(v))) out.bad.push(`${name}(${n.join(', ')})`)
  }
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  const ctx = {
    get font() { return state.font as string }, set font(v: string) { state.font = v },
    get fillStyle() { return state.fillStyle as string }, set fillStyle(v: string) { state.fillStyle = v },
    strokeStyle: '#000', lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    measureText: (t: string) => ({ width: t.length * size() * 0.55 }),
    fillText: (t: string, x: number, y: number) => {
      check('fillText', x, y)
      if (x < 0 || x > width || y < 0 || y > height) out.bad.push(`text out of bounds: "${t}" at ${x},${y}`)
      out.texts.push({ text: t, x, y, font: String(state.font), color: String(state.fillStyle) })
    },
    fillRect: (x: number, y: number, w: number, h: number) => check('fillRect', x, y, w, h),
    moveTo: (x: number, y: number) => check('moveTo', x, y),
    lineTo: (x: number, y: number) => check('lineTo', x, y),
    arc: (x: number, y: number, r: number) => check('arc', x, y, r),
    arcTo: (a: number, b: number, c: number, d: number, r: number) => check('arcTo', a, b, c, d, r),
    drawImage: () => { out.images++ },
    beginPath: () => {}, closePath: () => {}, stroke: () => {}, fill: () => {}, save: () => {}, restore: () => {}, clip: () => {},
    setLineDash: () => {}, setTransform: () => {},
  }
  out.ctx = ctx as unknown as SnapshotCtx
  return out
}
