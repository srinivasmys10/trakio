import { MAPS_ENABLED } from '../detail/mapConfig'
import { drawSnapshot, layoutSnapshot, snapshotPixelRatio, type SnapshotCtx, type SnapshotMap, type SnapshotTheme } from './renderSnapshot'
import { MAP_ASPECT, SNAPSHOT_PADDING, SNAPSHOT_WIDTH, type SnapshotModel } from './snapshotModel'

// ─── Snapshot image in the browser / WebView (PLAN §3.11) ────────────────────
// Bundled fonts → layout → optional map capture at the final pixel ratio →
// Canvas 2D → PNG blob. Everything happens on the device.

export interface SnapshotImage {
  blob: Blob
  width: number
  height: number
  /** The map was asked for but couldn't be drawn (offline, tiles, WebGL): the route-only diagram was used. */
  mapFallback: boolean
}

const FONT_FACES = ['700 64px Oswald', '600 32px Oswald', '400 28px "DM Sans"', '500 28px "DM Sans"', '400 24px "DM Mono"', '500 24px "DM Mono"']

/** Waits (briefly) for the app's self-hosted fonts so text doesn't fall back unpredictably. */
export async function waitForFonts(timeoutMs = 2500): Promise<void> {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fonts) return
  const load = Promise.all(FONT_FACES.map(f => fonts.load(f).catch(() => []))).then(() => fonts.ready)
  await Promise.race([load, new Promise(resolve => setTimeout(resolve, timeoutMs))])
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('The image could not be encoded.'))), 'image/png')
  })
}

export async function renderSnapshotImage(model: SnapshotModel, theme: SnapshotTheme, options: { withMap: boolean; online: boolean }): Promise<SnapshotImage> {
  await waitForFonts()
  const measureCanvas = document.createElement('canvas')
  measureCanvas.width = 1
  measureCanvas.height = 1
  const measure = measureCanvas.getContext('2d')
  if (!measure) throw new Error('This device can’t draw images.')
  const layout = layoutSnapshot(measure, model)
  const ratio = snapshotPixelRatio(layout.height, typeof window !== 'undefined' ? window.devicePixelRatio : 1)

  let map: SnapshotMap | null = null
  const wantMap = options.withMap && model.route !== null
  if (wantMap && MAPS_ENABLED && options.online) {
    try {
      const { captureRouteMap } = await import('./mapCapture')
      const width = SNAPSHOT_WIDTH - 2 * SNAPSHOT_PADDING
      map = await captureRouteMap({
        lines: model.route?.lines ?? [],
        width,
        height: Math.round(width * MAP_ASPECT),
        pixelRatio: ratio,
        dark: theme.name === 'dark',
        routeColor: theme.accent,
      })
    } catch {
      map = null
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(layout.width * ratio)
  canvas.height = Math.round(layout.height * ratio)
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This device can’t draw an image this large.')
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    drawSnapshot(ctx as SnapshotCtx, model, layout, theme, map)
    const blob = await canvasToBlob(canvas)
    return { blob, width: canvas.width, height: canvas.height, mapFallback: wantMap && map === null }
  } finally {
    // Release the pixel memory now; big canvases are what crash low-memory phones.
    canvas.width = 0
    canvas.height = 0
    if (map && 'width' in map.image) {
      (map.image as HTMLCanvasElement).width = 0
    }
  }
}
