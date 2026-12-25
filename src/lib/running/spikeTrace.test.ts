import { describe, expect, it } from 'vitest'
import { parseSpikeTrace, pressureAltitudeM } from './spikeTrace'
import { processTrack } from './trackProcessing'

const TRACE = [
  '{"type":"header","version":1,"spike":"S3","platform":"web","provider":"browser","device":"Pixel 8"}',
  '{"type":"event","t_ms":0,"name":"start"}',
  '{"type":"fix","t_ms":1000,"wall":1798000001000,"lat":51.5,"lon":-0.15,"acc":5.2,"speed":2.9,"alt":31}',
  '{"type":"fix","t_ms":2000,"lat":51.50003,"lon":-0.15,"acc":5.1,"altEllipsoid":78.4,"mock":false}',
  '{"type":"baro","t_ms":2000,"hPa":1012.0}',
  '{"type":"baro","t_ms":3000,"hPa":1011.0}',
  '{"type":"event","t_ms":2500,"name":"hidden"}',
  'not json',
  '{"type":"event","t_ms":9500,"name":"visible"}',
  '{"type":"fix","t_ms":10000,"lat":51.5003,"lon":-0.15,"acc":6,"mock":true}',
  '{"type":"fix","t_ms":11000,"lon":-0.15}',
  '{"type":"event","t_ms":12000,"name":"stop","reason":"user"}',
  '{"type":"fix","t_ms":11500,"lat',
].join('\n')

describe('parseSpikeTrace', () => {
  it('maps fixes, barometer, hidden periods and the stop event', () => {
    const { trace, header, badLines, stoppedCleanly } = parseSpikeTrace(TRACE)
    expect(header.device).toBe('Pixel 8')
    expect(badLines).toBe(3)
    expect(stoppedCleanly).toBe(true)
    expect(trace.platform).toBe('web')
    expect(trace.provider).toBe('browser')
    expect(trace.endMs).toBe(12_000)
    expect(trace.fixes).toHaveLength(3)
    expect(trace.fixes[0]).toEqual({
      tMs: 1000, wallMs: 1798000001000, lat: 51.5, lon: -0.15, accM: 5.2, speedMps: 2.9, altMslM: 31,
    })
    expect(trace.fixes[1].altEllipsoidM).toBe(78.4)
    expect(trace.fixes[1].mock).toBeUndefined()
    expect(trace.fixes[2].mock).toBe(true)
    expect(trace.interruptions).toEqual([{ startMs: 2500, endMs: 9500, reason: 'hidden_tab' }])
    expect(trace.baroRelAltM?.[0].value).toBe(0)
    expect(trace.baroRelAltM?.[1].value ?? 0).toBeCloseTo(8.3, 0)
  })

  it('marks a trace without a stop event and closes an open hidden period', () => {
    const { trace, stoppedCleanly } = parseSpikeTrace([
      '{"type":"fix","t_ms":0,"lat":51.5,"lon":-0.15,"acc":5}',
      '{"type":"event","t_ms":4000,"name":"hidden"}',
      '{"type":"fix","t_ms":20000,"lat":51.5,"lon":-0.15,"acc":5}',
    ].join('\n'))
    expect(stoppedCleanly).toBe(false)
    expect(trace.endMs).toBe(20_000)
    expect(trace.interruptions).toEqual([{ startMs: 4000, endMs: 20_000, reason: 'hidden_tab' }])
    const result = processTrack(trace)
    expect(result.gaps.find(g => g.reason === 'hidden_tab')).toBeDefined()
  })

  it('computes pressure altitude', () => {
    expect(pressureAltitudeM(1013.25, 1013.25)).toBe(0)
    expect(pressureAltitudeM(1001.29, 1013.25)).toBeCloseTo(100, -1)
  })
})
