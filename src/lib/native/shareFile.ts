import { isNativeApp } from './platform'

// ─── Saving / sharing a generated file (M7 export, reused by M8 snapshots) ──
// Native (Android, later iOS): write to the app cache (`exports/`) and open
// the system share sheet (Drive, Files, email, Strava…). Old exports are
// removed on a later launch, after a grace period so receiving apps can still
// read them. Browser: download through an object URL; `shareFile` uses the Web
// Share API with files where the browser supports it (mostly mobile). Files
// are made on the device and never uploaded to Trakio.

export interface OutgoingFile {
  fileName: string
  mime: string
  /** Text content (GPX/TCX) or binary (PNG). */
  data: string | Blob
}

export type DeliveryResult = 'shared' | 'downloaded' | 'cancelled'

const EXPORT_DIR = 'exports'

/** Keeps a name safe for every file system: letters, digits, dot, dash, underscore. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
  return (cleaned || 'trakio-file').slice(0, 100)
}

function toBlob(file: OutgoingFile): Blob {
  return file.data instanceof Blob ? file.data : new Blob([file.data], { type: file.mime })
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function isCancel(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return (error instanceof DOMException && error.name === 'AbortError') || /cancel|abort|dismiss/i.test(message)
}

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return String((error as { name?: unknown }).name ?? '')
  }
  return ''
}

/** Whether a Web Share rejection means the browser cannot share files, so a download is a sensible fallback. */
export function shouldFallbackToDownload(error: unknown): boolean {
  if (isCancel(error)) return false
  const name = errorName(error)
  return name === 'NotSupportedError' || name === 'TypeError'
}

// ─── Native ───────────────────────────────────────────────────────────────────

async function nativeShare(file: OutgoingFile, title: string): Promise<DeliveryResult> {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const path = `${EXPORT_DIR}/${safeFileName(file.fileName)}`
  const written = typeof file.data === 'string'
    ? await Filesystem.writeFile({ path, data: file.data, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true })
    : await Filesystem.writeFile({ path, data: await blobToBase64(file.data), directory: Directory.Cache, recursive: true })
  try {
    await Share.share({ title, files: [written.uri], dialogTitle: title })
    return 'shared'
  } catch (error) {
    if (isCancel(error)) return 'cancelled'
    throw error
  }
  // The file is not deleted here: the receiving app (e.g. an email draft) may
  // read it after the share sheet closes. `cleanUpSharedFiles` removes old
  // exports after a grace period on a later launch.
}

/**
 * Shares plain text (the snapshot's text summary when an image can't be made):
 * native share sheet, Web Share, or the clipboard as a last resort.
 */
export async function shareText(text: string, title: string): Promise<DeliveryResult | 'copied'> {
  let shareError: unknown = null
  try {
    if (isNativeApp()) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ title, text, dialogTitle: title })
      return 'shared'
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text })
      return 'shared'
    }
  } catch (error) {
    if (isCancel(error)) return 'cancelled'
    // A failed share still leaves the text copyable.
    shareError = error
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(text)
    return 'copied'
  }
  if (shareError !== null) throw shareError
  throw new Error('Sharing isn’t available here.')
}

/**
 * Native only: opens the share sheet for a file the native side already wrote
 * to `cache/exports/` (e.g. a diagnostics trace). Old exports are cleaned up on
 * a later launch after a grace period.
 */
export async function shareNativeFile(uri: string, title: string): Promise<DeliveryResult> {
  const { Share } = await import('@capacitor/share')
  try {
    await Share.share({ title, files: [uri], dialogTitle: title })
    return 'shared'
  } catch (error) {
    if (isCancel(error)) return 'cancelled'
    throw error
  }
}

/** Recent exports may still be read by the receiving app after the share sheet closes. */
export const SHARED_FILE_GRACE_MS = 24 * 60 * 60 * 1000

/** True once an export is old enough to remove; unknown timestamps are kept for safety. */
export function shouldDeleteSharedEntry(mtime: number | null | undefined, now: number, graceMs = SHARED_FILE_GRACE_MS): boolean {
  return typeof mtime === 'number' && Number.isFinite(mtime) && mtime > 0 && now - mtime >= graceMs
}

/** Removes old export files left behind by shares. Call once at startup. */
export async function cleanUpSharedFiles(now = Date.now()): Promise<void> {
  if (!isNativeApp()) return
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    let entries
    try {
      entries = (await Filesystem.readdir({ path: EXPORT_DIR, directory: Directory.Cache })).files
    } catch {
      return
    }
    for (const entry of entries) {
      try {
        let mtime = entry.mtime
        if (!(typeof mtime === 'number' && Number.isFinite(mtime) && mtime > 0)) {
          try {
            const info = await Filesystem.stat({ path: `${EXPORT_DIR}/${entry.name}`, directory: Directory.Cache })
            mtime = info.mtime
          } catch {
            /* unknown age: keep */
          }
        }
        if (!shouldDeleteSharedEntry(mtime, now)) continue
        const path = `${EXPORT_DIR}/${entry.name}`
        if (entry.type === 'directory') {
          await Filesystem.rmdir({ path, directory: Directory.Cache, recursive: true })
        } else {
          await Filesystem.deleteFile({ path, directory: Directory.Cache })
        }
      } catch {
        /* best effort per entry */
      }
    }
  } catch {
    /* nothing to clean */
  }
}

// ─── Browser ──────────────────────────────────────────────────────────────────

function browserDownload(file: OutgoingFile): DeliveryResult {
  const url = URL.createObjectURL(toBlob(file))
  const a = document.createElement('a')
  a.href = url
  a.download = safeFileName(file.fileName)
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoke later: some browsers start the download asynchronously.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}

function webShareFile(file: OutgoingFile): File | null {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof File === 'undefined') return null
  const shared = new File([toBlob(file)], safeFileName(file.fileName), { type: file.mime })
  try {
    return navigator.canShare({ files: [shared] }) ? shared : null
  } catch {
    return null
  }
}

/** Whether `shareFile` can open a share sheet here (native app, or a browser with Web Share for files). */
export function canShareFiles(sample: OutgoingFile = { fileName: 'trakio.gpx', mime: 'application/gpx+xml', data: '' }): boolean {
  return isNativeApp() || webShareFile(sample) !== null
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Native: the share sheet (which includes saving to Files/Drive). Browser: a download. */
export async function saveFile(file: OutgoingFile, title: string): Promise<DeliveryResult> {
  if (isNativeApp()) return nativeShare(file, title)
  return browserDownload(file)
}

/** Opens a share sheet; falls back to a download where sharing files isn't supported. */
export async function shareFile(file: OutgoingFile, title: string): Promise<DeliveryResult> {
  if (isNativeApp()) return nativeShare(file, title)
  const shared = webShareFile(file)
  if (!shared) return browserDownload(file)
  try {
    await navigator.share({ files: [shared], title })
    return 'shared'
  } catch (error) {
    if (isCancel(error)) return 'cancelled'
    // Some browsers refuse certain MIME types at share time: download instead.
    if (shouldFallbackToDownload(error)) return browserDownload(file)
    throw error
  }
}
