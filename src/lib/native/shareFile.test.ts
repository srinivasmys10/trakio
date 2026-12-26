import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SHARED_FILE_GRACE_MS, shouldDeleteSharedEntry, shouldFallbackToDownload, shareText,
} from './shareFile'

describe('shareFile helpers', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('keeps shared exports until the grace period has passed', () => {
    const now = 10 * SHARED_FILE_GRACE_MS
    expect(shouldDeleteSharedEntry(now - 1000, now)).toBe(false)
    expect(shouldDeleteSharedEntry(now - SHARED_FILE_GRACE_MS + 1, now)).toBe(false)
    expect(shouldDeleteSharedEntry(now - SHARED_FILE_GRACE_MS, now)).toBe(true)
    expect(shouldDeleteSharedEntry(undefined, now)).toBe(false)
    expect(shouldDeleteSharedEntry(0, now)).toBe(false)
  })

  it('only falls back to a download when sharing is unsupported', () => {
    expect(shouldFallbackToDownload(new DOMException('unsupported', 'NotSupportedError'))).toBe(true)
    expect(shouldFallbackToDownload(new TypeError('unsupported file'))).toBe(true)
    expect(shouldFallbackToDownload(new DOMException('cancelled', 'AbortError'))).toBe(false)
    expect(shouldFallbackToDownload(new DOMException('blocked', 'NotAllowedError'))).toBe(false)
    expect(shouldFallbackToDownload(new DOMException('bad data', 'DataError'))).toBe(false)
    expect(shouldFallbackToDownload(new Error('unknown'))).toBe(false)
  })

  it('shares text through navigator.share when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, clipboard: { writeText: vi.fn() } })
    await expect(shareText('hello', 'Summary')).resolves.toBe('shared')
    expect(share).toHaveBeenCalledWith({ title: 'Summary', text: 'hello' })
  })

  it('falls back to the clipboard when sharing text fails for a non-cancel reason', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('blocked', 'NotAllowedError'))
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })
    await expect(shareText('hello', 'Summary')).resolves.toBe('copied')
    expect(writeText).toHaveBeenCalledWith('hello')
  })

  it('reports cancellation without touching the clipboard', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'))
    const writeText = vi.fn()
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })
    await expect(shareText('hello', 'Summary')).resolves.toBe('cancelled')
    expect(writeText).not.toHaveBeenCalled()
  })
})
