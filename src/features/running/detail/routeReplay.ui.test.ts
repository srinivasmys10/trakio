import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildRunActivity } from '../../../lib/running/activityRecord'
import { syntheticRun } from '../../../lib/running/__fixtures__/syntheticTraces'
import { buildActivityStream, streamToRawTrace } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'
import RouteDiagram from './RouteDiagram'
import { RouteReplayControls } from './RouteReplayControls'
import RunDetailView from './RunDetailView'
import { routeGeometry } from './runDetailModel'
import { buildRouteReplay, replayFrameAt, replayProgress } from './routeReplay'
import { REPLAY_DEFAULT_SPEED, REPLAY_SPEEDS, type RouteReplayState } from './useRouteReplay'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const START = Date.UTC(2026, 11, 26, 19, 30, 0)

function setup(options: Parameters<typeof syntheticRun>[0] = {}) {
  const { trace } = syntheticRun({ seed: 5, distanceKm: 2, climbM: 0, ...options })
  const processed = processTrack(trace)
  const activity = buildRunActivity({ id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android' })
  const stream = buildActivityStream(trace, processed, { source: 'phone', platform: 'android', provider: 'fused' })
  const replayed = processTrack(streamToRawTrace(stream))
  const geometry = routeGeometry(replayed.points)
  if (!geometry) throw new Error('expected route geometry')
  const replay = buildRouteReplay(replayed, geometry.lineIndices)
  if (!replay) throw new Error('expected route replay')
  return { activity, geometry, replay }
}

function replayState(replay: ReturnType<typeof setup>['replay'], timeMs: number, overrides: Partial<RouteReplayState> = {}): RouteReplayState {
  const frame = replayFrameAt(replay, timeMs)
  return {
    timeMs,
    playing: false,
    speed: 4,
    frame,
    progress: replayProgress(replay, frame),
    durationMs: replay.durationMs,
    skippedMs: replay.skippedMs,
    atEnd: timeMs >= replay.durationMs,
    toggle: () => {},
    seek: () => {},
    changeSpeed: () => {},
    play: () => {},
    pause: () => {},
    ...overrides,
  }
}

describe('RouteReplayControls', () => {
  it('offers 1×/2×/4×/8× speeds with 4× as the default', () => {
    expect(REPLAY_SPEEDS).toEqual([1, 2, 4, 8])
    expect(REPLAY_DEFAULT_SPEED).toBe(4)
  })

  it('renders an accessible play button, timeline, moving time and speed options', () => {
    const { replay } = setup()
    const html = renderToString(createElement(RouteReplayControls, { replay, state: replayState(replay, 0) }))
    expect(html).toContain('aria-label="Route replay"')
    expect(html).toContain('aria-label="Play route replay"')
    expect(html).toContain('type="range"')
    expect(html).toContain('max="100"')
    expect(html).toContain('step="1"')
    expect(html).toContain('aria-label="Replay timeline"')
    expect(html).toContain('aria-label="Replay speed"')
    expect(html).toContain('aria-label="1× replay speed"')
    expect(html).toContain('aria-label="2× replay speed"')
    expect(html).toContain('aria-label="8× replay speed"')
    expect(html).toContain('aria-pressed="true" aria-label="4× replay speed"')
    expect(html).toContain('aria-label="Share replay"')
    expect(html).toContain('aria-label="Full screen replay"')
    expect(html).toContain('0.00 km')
    expect(html).not.toContain('Pauses and signal gaps are skipped.')
  })

  it('labels pause, restart at the end and skipped pauses', () => {
    const { replay } = setup({ manualPauses: [{ fromS: 100, toS: 130 }] })
    const playing = renderToString(createElement(RouteReplayControls, {
      replay, state: replayState(replay, 1000, { playing: true }),
    }))
    expect(playing).toContain('aria-label="Pause route replay"')
    expect(playing).toContain('Pauses and signal gaps are skipped.')

    const end = renderToString(createElement(RouteReplayControls, {
      replay, state: replayState(replay, replay.durationMs),
    }))
    expect(end).toContain('aria-label="Replay route from start"')
    expect(end).toContain('2.00 km')
  })
})

describe('RouteDiagram replay', () => {
  it('draws travelled progress and the marker over the static route', () => {
    const { geometry, replay } = setup()
    const frame = replayFrameAt(replay, replay.durationMs / 2)
    const progress = replayProgress(replay, frame)
    const html = renderToString(createElement(RouteDiagram, { geometry, label: 'Route map', progress }))
    expect(html).toContain('rd-route--replay')
    expect(html).toContain('rd-route__progress')
    expect(html).toContain('rd-route__marker')
    expect(html).toContain('rd-route__start')
    expect(html).toContain('rd-route__finish')
  })

  it('omits replay layers when no progress is supplied', () => {
    const { geometry } = setup()
    const html = renderToString(createElement(RouteDiagram, { geometry, label: 'Route map' }))
    expect(html).not.toContain('rd-route--replay')
    expect(html).not.toContain('rd-route__marker')
  })
})

describe('RunDetailView replay integration', () => {
  it('shows the replay controls on a routable run with the SVG fallback when offline', () => {
    const { activity, geometry, replay } = setup()
    const html = renderToString(createElement(RunDetailView, {
      activity,
      syncState: 'synced',
      route: { status: 'ready', geometry, replay },
      series: [],
      breaks: null,
      online: false,
      dark: false,
      onBack: () => {},
      onEdit: () => {},
      onDelete: () => {},
      onExport: () => {},
      onSnapshot: () => {},
      onRetryRoute: () => {},
    }))
    expect(html).toContain('aria-label="Route replay"')
    expect(html).toContain('rd-route--replay')
    expect(html).toContain('aria-label="Share replay"')
    expect(html).toContain('aria-label="Full screen replay"')
    expect(html).toContain('Offline: the route is shown without the map.')
  })

  it('does not show replay controls when the run has no route or no replay timeline', () => {
    const { activity, geometry } = setup()
    const base = {
      activity, syncState: 'synced' as const, series: [], breaks: null, online: false, dark: false,
      onBack: () => {}, onEdit: () => {}, onDelete: () => {}, onExport: () => {}, onSnapshot: () => {}, onRetryRoute: () => {},
    }
    const noRoute = renderToString(createElement(RunDetailView, { ...base, route: { status: 'none' } }))
    expect(noRoute).not.toContain('Route replay')
    const noReplay = renderToString(createElement(RunDetailView, { ...base, route: { status: 'ready', geometry, replay: null } }))
    expect(noReplay).not.toContain('Route replay')
    expect(noReplay).toContain('rd-route')
  })
})
