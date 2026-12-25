import { describe, expect, it } from 'vitest'
import {
  MAX_OCR_IMAGE_BYTES, OcrError, OCR_MAX_DIMENSION, describeOcrProgress,
  resolveOcrAssetUrls, targetImageSize, validateOcrImage,
} from './ocr'

describe('validateOcrImage', () => {
  it('accepts common image types within the size limit', () => {
    expect(validateOcrImage({ type: 'image/jpeg', size: 1024 })).toBeNull()
    expect(validateOcrImage({ type: 'image/png', size: MAX_OCR_IMAGE_BYTES })).toBeNull()
    expect(validateOcrImage({ type: 'image/webp', size: 10, name: 'list.webp' })).toBeNull()
  })

  it('accepts an extension fallback when the browser provides no MIME type', () => {
    expect(validateOcrImage({ type: '', size: 1024, name: 'list.PNG' })).toBeNull()
    expect(validateOcrImage({ type: 'application/octet-stream', size: 1024, name: 'list.jpg' })).toBeNull()
  })

  it('rejects empty, oversized and unsupported files with actionable messages', () => {
    const empty = validateOcrImage({ type: 'image/jpeg', size: 0 })
    expect(empty).toBeInstanceOf(OcrError)
    expect(empty?.code).toBe('empty-image')

    const large = validateOcrImage({ type: 'image/jpeg', size: MAX_OCR_IMAGE_BYTES + 1 })
    expect(large?.code).toBe('too-large')
    expect(large?.message).toMatch(/paste the list as text/i)

    const unsupported = validateOcrImage({ type: 'application/pdf', size: 1024, name: 'list.pdf' })
    expect(unsupported?.code).toBe('unsupported-type')

    const heic = validateOcrImage({ type: 'image/heic', size: 1024, name: 'list.heic' })
    expect(heic?.code).toBe('unsupported-type')
  })
})

describe('targetImageSize', () => {
  it('keeps small images unchanged', () => {
    expect(targetImageSize(800, 600)).toEqual({ width: 800, height: 600, scaled: false })
  })

  it('scales the longest edge down to the max dimension', () => {
    expect(targetImageSize(4000, 3000)).toEqual({
      width: OCR_MAX_DIMENSION,
      height: 1500,
      scaled: true,
    })
    expect(targetImageSize(1500, 5000, 2000)).toEqual({
      width: 600,
      height: 2000,
      scaled: true,
    })
  })

  it('handles invalid dimensions without dividing by zero', () => {
    expect(targetImageSize(0, 100)).toEqual({ width: 0, height: 0, scaled: false })
    expect(targetImageSize(Number.NaN, 100)).toEqual({ width: 0, height: 0, scaled: false })
  })
})

describe('OCR progress and asset URLs', () => {
  it('maps tesseract status strings to readable labels', () => {
    expect(describeOcrProgress('recognizing text', 0.42)).toBe('Reading the image… 42%')
    expect(describeOcrProgress('loading language traineddata', 0.1)).toBe('Loading English text data…')
    expect(describeOcrProgress('loading tesseract core', 0)).toBe('Loading the text reader…')
    expect(describeOcrProgress('', Number.NaN)).toBe('Reading the image…')
  })

  it('resolves same-origin paths relative to the app base', () => {
    expect(resolveOcrAssetUrls('/ocr', 'https://app.example/planner')).toEqual({
      worker: 'https://app.example/ocr/worker.min.js',
      core: 'https://app.example/ocr/core',
      lang: 'https://app.example/ocr/lang',
    })
    expect(resolveOcrAssetUrls('/ocr/', 'https://app.example/sub/').worker).toBe(
      'https://app.example/ocr/worker.min.js',
    )
  })
})
