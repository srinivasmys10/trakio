import type { MapCapture } from '../snapshot/mapCapture'
import type { SnapshotCtx } from '../snapshot/renderSnapshot'
import {
  REPLAY_CLIP_FPS, REPLAY_CLIP_HEIGHT, REPLAY_CLIP_WIDTH,
  replayClipFrameAt, replayClipFrameAtMovingTime, type ReplayClipFrame, type ReplayClipModel,
} from './replayClipModel'
import { drawReplayClip, layoutReplayClip } from './replayClipRender'

// ─── Replay clip recording (browser only, lazy chunk) ────────────────────────
// Renders frames to a 1080×1920 canvas at 30 fps and captures them with
// MediaRecorder. MP4 is preferred where the browser can encode it; WebM is
// used otherwise. Nothing leaves the device. When video recording is absent
// the dialog falls back to a still PNG of the replay frame.

export interface ReplayClipFormat {
  mime: string
  extension: 'mp4' | 'webm'
}

export interface ReplayClipRecording {
  blob: Blob
  /** Container MIME for sharing (video/mp4 or video/webm). */
  mime: string
  extension: 'mp4' | 'webm'
  width: number
  height: number
  durationMs: number
  mapFallback: boolean
}

export interface ReplayClipStill {
  blob: Blob
  width: number
  height: number
  mapFallback: boolean
}

const CLIP_FORMATS: readonly ReplayClipFormat[] = [
  { mime: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mime: 'video/mp4', extension: 'mp4' },
  { mime: 'video/webm;codecs=vp9', extension: 'webm' },
  { mime: 'video/webm;codecs=vp8', extension: 'webm' },
  { mime: 'video/webm', extension: 'webm' },
]

const FONT_FACES = [
  '800 92px Anybody', '800 76px Anybody', '800 64px Anybody', '800 60px Anybody', '800 42px Anybody',
  '800 38px Anybody', '800 32px Anybody', '700 30px Anybody', '700 28px Anybody',
  '600 30px "Instrument Sans"', '600 26px "Instrument Sans"', '500 24px "Instrument Sans"', '400 26px "Instrument Sans"',
]

/** Wait briefly for the self-hosted fonts so canvas text matches the app. */
export async function waitForClipFonts(timeoutMs = 2500): Promise<void> {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fonts) return
  const load = Promise.all(FONT_FACES.map(face => fonts.load(face).catch(() => []))).then(() => fonts.ready)
  await Promise.race([load, new Promise(resolve => setTimeout(resolve, timeoutMs))])
}

function formatSupported(format: ReplayClipFormat): boolean {
  if (typeof MediaRecorder === 'undefined') return false
  try {
    return typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(format.mime)
  } catch {
    return false
  }
}

export function pickReplayClipFormat(): ReplayClipFormat | null {
  for (const format of CLIP_FORMATS) {
    if (formatSupported(format)) return format
  }
  return null
}

/** Creates a MediaRecorder for the first accepted format (MP4 first, then WebM). */
function createClipRecorder(stream: MediaStream): { recorder: MediaRecorder; format: ReplayClipFormat } {
  if (typeof MediaRecorder === 'undefined') throw new Error('Video recording isn’t supported here.')
  let lastError: unknown = null
  for (const format of CLIP_FORMATS) {
    if (!formatSupported(format)) continue
    try {
      const recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 6_000_000 })
      return { recorder, format }
    } catch (error) {
      lastError = error
    }
  }
  if (lastError instanceof Error) throw lastError
  throw new Error('Video recording isn’t supported here.')
}

export function canRecordReplayClip(): boolean {
  if (pickReplayClipFormat() === null || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    return typeof canvas.captureStream === 'function'
  } catch {
    return false
  }
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

function usableMap(map: MapCapture | null): MapCapture | null {
  return map && map.bounds ? map : null
}

function measureContext(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This device can’t draw the replay clip.')
  return ctx
}

function containerMime(format: ReplayClipFormat): string {
  return format.extension === 'mp4' ? 'video/mp4' : 'video/webm'
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The replay image could not be encoded.'))), 'image/png')
  })
}

export async function recordReplayClip({ model, map, canvas: providedCanvas, onProgress, signal }: {
  model: ReplayClipModel
  map: MapCapture | null
  /** Optional on-screen preview canvas; otherwise a private canvas is made. */
  canvas?: HTMLCanvasElement | null
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}): Promise<ReplayClipRecording> {
  if (!pickReplayClipFormat()) throw new Error('Video recording isn’t supported here.')
  if (signal?.aborted) throw abortError()
  await waitForClipFonts()
  if (signal?.aborted) throw abortError()

  const ownsCanvas = !providedCanvas
  const canvas = providedCanvas ?? document.createElement('canvas')
  const measure = measureContext()
  let stream: MediaStream | null = null
  try {
    const mapImage = usableMap(map)
    canvas.width = REPLAY_CLIP_WIDTH
    canvas.height = REPLAY_CLIP_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This device can’t draw the replay clip.')
    const layout = layoutReplayClip(measure as unknown as SnapshotCtx, model)
    const clipCtx = ctx as unknown as SnapshotCtx
    const draw = (frame: ReplayClipFrame) => {
      drawReplayClip(clipCtx, model, layout, frame, mapImage)
    }
    draw(replayClipFrameAt(model, 0))

    if (typeof canvas.captureStream !== 'function') throw new Error('Video recording isn’t supported here.')
    try {
      stream = canvas.captureStream(REPLAY_CLIP_FPS)
    } catch {
      throw new Error('Video recording isn’t supported here.')
    }
    const { recorder, format } = createClipRecorder(stream)

    const blob = await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = []
      let settled = false
      let raf = 0
      let timer = 0

      const cleanup = () => {
        cancelAnimationFrame(raf)
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }

      const fail = (error: unknown) => {
        if (settled) return
        settled = true
        cleanup()
        try { if (recorder.state !== 'inactive') recorder.stop() } catch { /* already stopped */ }
        reject(error)
      }

      const onAbort = () => { fail(abortError()) }

      signal?.addEventListener('abort', onAbort, { once: true })
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data)
      }
      recorder.onerror = () => { fail(new Error('Could not record the replay clip.')) }
      recorder.onstop = () => {
        if (settled) return
        settled = true
        cleanup()
        const output = new Blob(chunks, { type: containerMime(format) })
        if (output.size <= 0) reject(new Error('The replay clip was empty.'))
        else resolve(output)
      }

      try {
        recorder.start()
      } catch (error) {
        fail(error)
        return
      }

      const startedAt = performance.now()
      const tick = (now: number) => {
        if (settled) return
        if (signal?.aborted) { onAbort(); return }
        const elapsed = Math.min(model.durationMs, Math.max(0, now - startedAt))
        draw(replayClipFrameAt(model, elapsed))
        onProgress?.(elapsed / model.durationMs)
        if (elapsed >= model.durationMs) {
          draw(replayClipFrameAt(model, model.durationMs))
          onProgress?.(1)
          // Keep the final frame on the canvas briefly so the recorder captures it.
          timer = setTimeout(() => {
            if (settled) return
            try { recorder.stop() } catch (error) { fail(error) }
          }, 160)
          return
        }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })

    return {
      blob,
      mime: containerMime(format),
      extension: format.extension,
      width: REPLAY_CLIP_WIDTH,
      height: REPLAY_CLIP_HEIGHT,
      durationMs: model.durationMs,
      mapFallback: mapImage === null,
    }
  } finally {
    stream?.getTracks().forEach(track => track.stop())
    if (ownsCanvas) {
      canvas.width = 0
      canvas.height = 0
    }
    measure.canvas.width = 0
    measure.canvas.height = 0
  }
}

export async function renderReplayClipStill({ model, timeMs, map }: {
  model: ReplayClipModel
  /** Moving-timeline position of the current replay frame, ms. */
  timeMs: number
  map: MapCapture | null
}): Promise<ReplayClipStill> {
  await waitForClipFonts()
  const canvas = document.createElement('canvas')
  canvas.width = REPLAY_CLIP_WIDTH
  canvas.height = REPLAY_CLIP_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This device can’t draw the replay image.')
  const measure = measureContext()
  try {
    const mapImage = usableMap(map)
    const layout = layoutReplayClip(measure as unknown as SnapshotCtx, model)
    const frame = replayClipFrameAtMovingTime(model, timeMs)
    drawReplayClip(ctx as unknown as SnapshotCtx, model, layout, frame, mapImage)
    const blob = await canvasToBlob(canvas)
    return {
      blob,
      width: REPLAY_CLIP_WIDTH,
      height: REPLAY_CLIP_HEIGHT,
      mapFallback: mapImage === null,
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
    measure.canvas.width = 0
    measure.canvas.height = 0
  }
}
