import { describe, expect, it } from 'vitest'
import { parseHeartRateMeasurement } from './heartRateStrap'

const dv = (bytes: number[]) => new DataView(new Uint8Array(bytes).buffer)

describe('parseHeartRateMeasurement', () => {
  it('reads 8-bit and 16-bit values', () => {
    expect(parseHeartRateMeasurement(dv([0x00, 72]))).toBe(72)
    expect(parseHeartRateMeasurement(dv([0x16, 150, 0x10, 0x02]))).toBe(150) // RR intervals after
    expect(parseHeartRateMeasurement(dv([0x01, 0xb4, 0x00]))).toBe(180)
  })

  it('rejects malformed and zero readings', () => {
    expect(parseHeartRateMeasurement(dv([0x00]))).toBeNull()
    expect(parseHeartRateMeasurement(dv([0x01, 0x50]))).toBeNull()
    expect(parseHeartRateMeasurement(dv([0x00, 0]))).toBeNull()
  })
})
