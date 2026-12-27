import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeCanvas, type FakeCanvas } from '../snapshot/fakeCanvas'
import { routeGeometry } from '../detail/runDetailModel'
import { buildRouteReplay } from '../detail/routeReplay'
import { sampleRun } from '../snapshot/testRuns'
import type { MapCapture } from '../snapshot/mapCapture'
import { buildReplayClipModel, type ReplayClipModel, type ReplayClipParts } from './replayClipModel'
import {
  canRecordReplayClip, pickReplayClipFormat, recordReplayClip, renderReplayClipStill,
} from './replayClipRecorder'

function modelFixture(km = 3.2, parts?: Partial<ReplayClipParts>): ReplayClipModel {
  const run = sampleRun(km)
  const geometry = routeGeometry(run.processed.points)
  if (!geometry) throw new Error('expected route geometry')
  const replay = buildRouteReplay(run.processed, geometry.lineIndices)
  if (!replay) throw new Error('expected route replay')
  const model = buildReplayClipModel({
    activity: run.activity, processed: run.processed, replay, units: 'metric', dark: true, speed: 4, parts,
  })
  if (!model) throw new Error('expected clip model')
  return model
}

interface TrackStub { stop: ReturnType<typeof vi.fn> }
interface CanvasStub {
  width: number
  height: number
  fake: FakeCanvas
  tracks: TrackStub[]
  getContext: (type: string) => CanvasRenderingContext2D | null
  toBlob: (callback: (blob: Blob | null) => void, type?: string) => void
  captureStream?: (fps?: number) => { getTracks: () => TrackStub[] }
}

function canvasStub({ capture = true } = {}): CanvasStub {
  const fake = fakeCanvas()
  const tracks: TrackStub[] = []
  const canvas: CanvasStub = {
    width: 0,
    height: 0,
    fake,
    tracks,
    getContext: (type) => {
      if (type !== '2d') return null
      // CanvasRenderingContext2D.canvas points back to its canvas in browsers.
      ;(fake.ctx as unknown as { canvas?: CanvasStub }).canvas = canvas
      return fake.ctx as unknown as CanvasRenderingContext2D
    },
    toBlob: (callback, type = 'image/png') => callback(new Blob(['image-bytes'], { type })),
  }
  if (capture) {
    canvas.captureStream = vi.fn(() => {
      const track = { stop: vi.fn() }
      tracks.push(track)
      return { getTracks: () => [track] }
    })
  }
  return canvas
}

function stubDocument({ capture = true } = {}) {
  const canvases: CanvasStub[] = []
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`)
      const canvas = canvasStub({ capture })
      canvases.push(canvas)
      return canvas
    },
  })
  return canvases
}

class FakeMediaRecorder {
  static supported: (mime: string) => boolean = () => true
  static failConstruct: (mime: string) => boolean = () => false
  static attempts: string[] = []

  static reset() {
    FakeMediaRecorder.supported = () => true
    FakeMediaRecorder.failConstruct = () => false
    FakeMediaRecorder.attempts = []
  }

  static isTypeSupported(mime: string) {
    return FakeMediaRecorder.supported(mime)
  }

  state: 'inactive' | 'recording' = 'inactive'
  mimeType: string
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onerror: (() => void) | null = null
  onstop: (() => void) | null = null

  constructor(_stream: unknown, options?: MediaRecorderOptions) {
    const mime = options?.mimeType ?? ''
    FakeMediaRecorder.attempts.push(mime)
    if (FakeMediaRecorder.failConstruct(mime)) throw new Error(`unsupported ${mime}`)
    this.mimeType = mime
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['video-bytes'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

interface RafDriver {
  flush: (time: number) => void
  count: () => number
}

function stubAnimation(): RafDriver {
  let nextId = 0
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++nextId
    callbacks.set(id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { callbacks.delete(id) })
  return {
    count: () => callbacks.size,
    flush: (time: number) => {
      const pending = [...callbacks.values()]
      callbacks.clear()
      for (const callback of pending) callback(time)
    },
  }
}

async function waitForFrame(driver: RafDriver): Promise<void> {
  for (let i = 0; i < 20 && driver.count() === 0; i++) await Promise.resolve()
  expect(driver.count()).toBeGreaterThan(0)
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  FakeMediaRecorder.reset()
})

describe('clip recording capabilities', () => {
  it('reports no video recording without MediaRecorder or canvas capture', () => {
    expect(pickReplayClipFormat()).toBeNull()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    expect(canRecordReplayClip()).toBe(false)
    stubDocument({ capture: false })
    expect(canRecordReplayClip()).toBe(false)
    stubDocument({ capture: true })
    expect(canRecordReplayClip()).toBe(true)
  })

  it('prefers MP4 and falls back to WebM', () => {
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    FakeMediaRecorder.supported = mime => mime.startsWith('video/mp4') || mime.startsWith('video/webm')
    expect(pickReplayClipFormat()).toEqual({ mime: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' })
    FakeMediaRecorder.supported = mime => !mime.startsWith('video/mp4') && mime.startsWith('video/webm')
    expect(pickReplayClipFormat()).toEqual({ mime: 'video/webm;codecs=vp9', extension: 'webm' })
    FakeMediaRecorder.supported = () => false
    expect(pickReplayClipFormat()).toBeNull()
  })

  it('tries the first format when isTypeSupported is unavailable', () => {
    vi.stubGlobal('MediaRecorder', class {})
    expect(pickReplayClipFormat()).toEqual({ mime: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' })
  })
})

describe('renderReplayClipStill', () => {
  it('renders a 1080×1920 PNG still with the route-only fallback', async () => {
    const canvases = stubDocument()
    const model = modelFixture()
    const still = await renderReplayClipStill({ model, timeMs: 0, map: null })
    expect(still.width).toBe(1080)
    expect(still.height).toBe(1920)
    expect(still.mapFallback).toBe(true)
    expect(still.blob.type).toBe('image/png')
    expect(still.blob.size).toBeGreaterThan(0)
    const main = canvases[0]
    expect(main.fake.bad).toEqual([])
    expect(main.fake.images).toBe(0)
    expect(main.fake.texts.some(t => t.text === 'Route replay')).toBe(true)
    expect(main.width).toBe(0)
    expect(main.height).toBe(0)
  })

  it('uses a captured map with bounds and treats one without bounds as route-only', async () => {
    stubDocument()
    const model = modelFixture()
    const coords = (model.route?.lines ?? []).flat()
    const lons = coords.map(c => c[0])
    const lats = coords.map(c => c[1])
    const map: MapCapture = {
      image: {} as HTMLCanvasElement,
      attribution: '© Test tiles',
      bounds: { west: Math.min(...lons) - 0.01, east: Math.max(...lons) + 0.01, south: Math.min(...lats) - 0.01, north: Math.max(...lats) + 0.01 },
    }
    const withMap = await renderReplayClipStill({ model, timeMs: 0, map })
    expect(withMap.mapFallback).toBe(false)
    const noBounds: MapCapture = { image: {} as HTMLCanvasElement, attribution: '© Test tiles' }
    const without = await renderReplayClipStill({ model, timeMs: 0, map: noBounds })
    expect(without.mapFallback).toBe(true)
  })
})

describe('recordReplayClip', () => {
  it('records an MP4 clip at 30 fps using MediaRecorder and releases its canvas', async () => {
    vi.useFakeTimers()
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const driver = stubAnimation()
    const canvases = stubDocument()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    FakeMediaRecorder.supported = mime => mime.startsWith('video/mp4') || mime.startsWith('video/webm')

    const model = modelFixture()
    const progress: number[] = []
    const promise = recordReplayClip({
      model, map: null, onProgress: fraction => progress.push(fraction),
    })
    await waitForFrame(driver)
    expect(canvases[0].captureStream).toHaveBeenCalledWith(30)

    now = 0
    driver.flush(0)
    now = 1000
    driver.flush(1000)
    expect(progress[0]).toBe(0)
    expect(progress[1]).toBeCloseTo(1000 / model.durationMs, 3)

    now = model.durationMs
    driver.flush(model.durationMs)
    expect(progress.at(-1)).toBe(1)
    vi.advanceTimersByTime(160)
    const recording = await promise

    expect(recording.width).toBe(1080)
    expect(recording.height).toBe(1920)
    expect(recording.durationMs).toBe(10_000)
    expect(recording.extension).toBe('mp4')
    expect(recording.mime).toBe('video/mp4')
    expect(recording.blob.type).toBe('video/mp4')
    expect(recording.mapFallback).toBe(true)
    expect(FakeMediaRecorder.attempts[0]).toBe('video/mp4;codecs=avc1.42E01E')
    expect(canvases[0].tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(canvases[0].width).toBe(0)
    expect(canvases[0].height).toBe(0)
    expect(canvases[0].fake.texts.some(t => t.text === 'Made with Trakio')).toBe(true)
    // The final frames show the activity summary end card.
    expect(canvases[0].fake.texts.some(t => t.text === 'Activity summary')).toBe(true)
  })

  it('falls back to WebM when MP4 cannot be created', async () => {
    vi.useFakeTimers()
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const driver = stubAnimation()
    stubDocument()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    FakeMediaRecorder.failConstruct = mime => mime.startsWith('video/mp4')

    const model = modelFixture()
    const promise = recordReplayClip({ model, map: null })
    await waitForFrame(driver)
    now = model.durationMs
    driver.flush(model.durationMs)
    vi.advanceTimersByTime(160)
    const recording = await promise

    expect(FakeMediaRecorder.attempts.slice(0, 2).every(mime => mime.startsWith('video/mp4'))).toBe(true)
    expect(recording.extension).toBe('webm')
    expect(recording.mime).toBe('video/webm')
    expect(recording.blob.type).toBe('video/webm')
    expect(FakeMediaRecorder.attempts.at(-1)).toBe('video/webm;codecs=vp9')
  })

  it('keeps a caller-provided preview canvas sized after recording', async () => {
    vi.useFakeTimers()
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const driver = stubAnimation()
    const canvases = stubDocument()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    const preview = canvasStub()
    const model = modelFixture()

    const promise = recordReplayClip({ model, map: null, canvas: preview as unknown as HTMLCanvasElement })
    await waitForFrame(driver)
    expect(preview.captureStream).toHaveBeenCalledWith(30)
    now = model.durationMs
    driver.flush(model.durationMs)
    vi.advanceTimersByTime(160)
    const recording = await promise

    expect(recording.durationMs).toBe(10_000)
    expect(preview.width).toBe(1080)
    expect(preview.height).toBe(1920)
    expect(preview.tracks[0].stop).toHaveBeenCalledTimes(1)
    // Only the internal measuring canvas was created and released.
    expect(canvases).toHaveLength(1)
    expect(canvases[0].width).toBe(0)
    expect(canvases[0].height).toBe(0)
  })

  it('records only the replay length when the end summary is hidden', async () => {
    vi.useFakeTimers()
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const driver = stubAnimation()
    const canvases = stubDocument()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    const model = modelFixture(3.2, { summary: false })
    expect(model.durationMs).toBe(7_500)

    const promise = recordReplayClip({ model, map: null })
    await waitForFrame(driver)
    now = model.durationMs
    driver.flush(model.durationMs)
    vi.advanceTimersByTime(160)
    const recording = await promise

    expect(recording.durationMs).toBe(7_500)
    expect(canvases[0].fake.texts.some(t => t.text === 'Activity summary')).toBe(false)
    expect(canvases[0].fake.texts.some(t => t.text === 'Route replay')).toBe(true)
  })

  it('releases its canvas and stops tracks when aborted', async () => {
    vi.useFakeTimers()
    let now = 0
    vi.stubGlobal('performance', { now: () => now })
    const driver = stubAnimation()
    const canvases = stubDocument()
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    const model = modelFixture()
    const controller = new AbortController()

    const promise = recordReplayClip({ model, map: null, signal: controller.signal })
    await waitForFrame(driver)
    now = 0
    driver.flush(0)
    controller.abort()
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(canvases[0].tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(canvases[0].width).toBe(0)
    expect(canvases[0].height).toBe(0)
    expect(driver.count()).toBe(0)
  })
})
