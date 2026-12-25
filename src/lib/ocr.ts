// ─── Browser-side OCR for workout list photos ────────────────────────────────
// Images are read entirely in the browser with tesseract.js (lazy-loaded only
// when a scan starts). Assets (worker, WASM core, English data) are served from
// this app's own origin by the `trakio-ocr-assets` Vite plugin, so no image,
// text or request goes to a third-party OCR service.

export const OCR_ASSET_BASE = '/ocr'
export const MAX_OCR_IMAGE_BYTES = 20 * 1024 * 1024
export const OCR_MAX_DIMENSION = 2000

const SUPPORTED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/gif',
])
const SUPPORTED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'])

export type OcrErrorCode =
  | 'unsupported-type'
  | 'too-large'
  | 'empty-image'
  | 'read-failed'
  | 'cancelled'
  | 'no-text'
  | 'worker-failed'

export class OcrError extends Error {
  readonly code: OcrErrorCode

  constructor(code: OcrErrorCode, message: string) {
    super(message)
    this.name = 'OcrError'
    this.code = code
  }
}

export interface OcrImageLike {
  type: string
  size: number
  name?: string
}

/** Returns a user-facing error for an unacceptable image, or null when it is OK. */
export function validateOcrImage(file: OcrImageLike): OcrError | null {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return new OcrError('empty-image', 'That image is empty. Try another photo or paste the list as text.')
  }
  if (file.size > MAX_OCR_IMAGE_BYTES) {
    return new OcrError(
      'too-large',
      'That image is larger than 20 MB. Choose a smaller photo or paste the list as text.',
    )
  }

  const type = file.type.trim().toLowerCase()
  const extension = file.name?.includes('.')
    ? file.name.split('.').pop()?.toLowerCase() ?? ''
    : ''
  const typeAccepted = SUPPORTED_IMAGE_TYPES.has(type) ||
    ((type === '' || type === 'application/octet-stream') && SUPPORTED_IMAGE_EXTENSIONS.has(extension))
  if (!typeAccepted) {
    return new OcrError(
      'unsupported-type',
      'Use a JPEG, PNG, WEBP, BMP or GIF image, or paste the list as text.',
    )
  }
  return null
}

export interface TargetImageSize {
  width: number
  height: number
  scaled: boolean
}

/** Scales a large photo down so its longest edge is at most `maxDimension`. */
export function targetImageSize(
  width: number,
  height: number,
  maxDimension = OCR_MAX_DIMENSION,
): TargetImageSize {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0, scaled: false }
  }
  const max = Number.isFinite(maxDimension) && maxDimension > 0 ? maxDimension : OCR_MAX_DIMENSION
  const longest = Math.max(width, height)
  if (longest <= max) {
    return { width: Math.round(width), height: Math.round(height), scaled: false }
  }
  const scale = max / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true,
  }
}

/** User-facing status text for tesseract's progress callbacks. */
export function describeOcrProgress(status: string, progress: number): string {
  const safe = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0
  const percent = Math.round(safe * 100)
  const value = status.toLowerCase()
  if (value.includes('recognizing')) return `Reading the image… ${percent}%`
  if (value.includes('loading language')) return 'Loading English text data…'
  if (value.includes('loading tesseract core')) return 'Loading the text reader…'
  if (value.includes('initializing')) return 'Starting the text reader…'
  if (value.includes('loading')) return 'Loading the text reader…'
  return safe > 0 && safe < 1 ? `Preparing the image… ${percent}%` : 'Reading the image…'
}

export interface OcrAssetUrls {
  worker: string
  core: string
  lang: string
}

/** Resolves the same-origin URLs for the self-hosted OCR assets. */
export function resolveOcrAssetUrls(base = OCR_ASSET_BASE, baseHref?: string): OcrAssetUrls {
  const origin = baseHref ?? (typeof window !== 'undefined' ? window.location.href : 'http://localhost/')
  const root = new URL(base.endsWith('/') ? base : `${base}/`, origin).href
  return {
    worker: `${root}worker.min.js`,
    core: `${root}core`,
    lang: `${root}lang`,
  }
}

function abortError(): OcrError {
  return new OcrError('cancelled', 'Image scan cancelled.')
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

async function prepareImageForOcr(file: Blob, maxDimension: number): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new OcrError('read-failed', 'Could not open that image. Try a different photo or paste the list as text.')
  }
  try {
    const target = targetImageSize(bitmap.width, bitmap.height, maxDimension)
    if (!target.scaled) return file
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const context = canvas.getContext('2d')
    if (!context) return file
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, target.width, target.height)
    context.drawImage(bitmap, 0, 0, target.width, target.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    return blob ?? file
  } finally {
    bitmap.close()
  }
}

interface OcrWorker {
  recognize(image: Blob | File): Promise<{ data: { text?: string } }>
  terminate(): Promise<unknown>
}

type CreateWorkerFn = (
  langs: string,
  oem: number | undefined,
  options: Record<string, unknown>,
) => Promise<OcrWorker>

interface OcrProgress {
  status: string
  progress: number
  /** Ready-to-display status, e.g. "Reading the image… 42%". */
  label: string
}

export interface RecognizeExerciseListOptions {
  onProgress?: (progress: OcrProgress) => void
  signal?: AbortSignal
  maxDimension?: number
}

/**
 * Reads text from a workout-list photo in the browser. Pass an AbortSignal to
 * cancel (the worker is terminated) and clean up when the panel unmounts.
 */
export async function recognizeExerciseListImage(
  file: File,
  options: RecognizeExerciseListOptions = {},
): Promise<string> {
  const invalid = validateOcrImage(file)
  if (invalid) throw invalid

  const { signal, onProgress } = options
  throwIfAborted(signal)
  const prepared = await prepareImageForOcr(file, options.maxDimension ?? OCR_MAX_DIMENSION)
  throwIfAborted(signal)

  const assets = resolveOcrAssetUrls()
  let worker: OcrWorker | null = null
  let rejectWorkerError: ((error: OcrError) => void) | null = null
  const workerError = new Promise<never>((_resolve, reject) => {
    rejectWorkerError = reject
  })
  workerError.catch(() => { /* handled by the race below */ })

  try {
    const module = await raceWithAbort(import('tesseract.js'), signal) as unknown as {
      createWorker?: CreateWorkerFn
      default?: { createWorker?: CreateWorkerFn }
    }
    const createWorker = module.createWorker ?? module.default?.createWorker
    if (!createWorker) {
      throw new OcrError(
        'worker-failed',
        'The text reader could not be loaded. Paste the list as text instead.',
      )
    }

    const creating = createWorker('eng', undefined, {
      workerPath: assets.worker,
      corePath: assets.core,
      langPath: assets.lang,
      workerBlobURL: false,
      logger: (message: { status?: string; progress?: number }) => {
        if (signal?.aborted) return
        const status = typeof message?.status === 'string' ? message.status : ''
        const rawProgress = typeof message?.progress === 'number' && Number.isFinite(message.progress)
          ? Math.min(1, Math.max(0, message.progress))
          : 0
        onProgress?.({
          status,
          progress: rawProgress,
          label: describeOcrProgress(status, rawProgress),
        })
      },
      errorHandler: () => {
        rejectWorkerError?.(new OcrError(
          'worker-failed',
          'Could not read text from that image. Check your connection or paste the list as text instead.',
        ))
      },
    })
    // If creation finishes after a cancel, clean the worker up instead of leaking it.
    creating.then(
      (lateWorker) => { if (signal?.aborted) void lateWorker.terminate().catch(() => {}) },
      () => { /* rejection is surfaced through the race */ },
    )

    const activeWorker = await raceWithAbort(Promise.race([creating, workerError]), signal)
    worker = activeWorker
    throwIfAborted(signal)

    const result = await raceWithAbort(worker.recognize(prepared), signal)
    throwIfAborted(signal)

    const text = (result?.data?.text ?? '').replace(/\r\n?/g, '\n').trim()
    if (!text) {
      throw new OcrError(
        'no-text',
        'No text was found in that image. Try a clearer photo or paste the list as text.',
      )
    }
    return text
  } catch (error) {
    if (error instanceof OcrError) throw error
    if (signal?.aborted) throw abortError()
    throw new OcrError(
      'worker-failed',
      'Could not read text from that image. Check your connection or paste the list as text instead.',
    )
  } finally {
    if (worker) {
      try {
        await worker.terminate()
      } catch {
        /* best-effort cleanup */
      }
    }
  }
}
