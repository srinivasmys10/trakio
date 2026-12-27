import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildRouteReplay } from '../detail/routeReplay'
import { routeGeometry } from '../detail/runDetailModel'
import { sampleRun } from '../snapshot/testRuns'
import ShareReplayDialog from './ShareReplayDialog'
import dialogSource from './ShareReplayDialog.tsx?raw'
import pageSource from '../detail/RunDetailPage.tsx?raw'
import viewSource from '../detail/RunDetailView.tsx?raw'
import recorderSource from './replayClipRecorder.ts?raw'
import modelSource from './replayClipModel.ts?raw'

function replayFixture() {
  const run = sampleRun(3.2)
  const geometry = routeGeometry(run.processed.points)
  if (!geometry) throw new Error('expected geometry')
  const replay = buildRouteReplay(run.processed, geometry.lineIndices)
  if (!replay) throw new Error('expected replay')
  return { ...run, replay }
}

describe('ShareReplayDialog', () => {
  it('renders the portrait clip preview dialog with a privacy note and prep state', () => {
    const { activity, processed, replay } = replayFixture()
    const html = renderToString(createElement(ShareReplayDialog, {
      activity, processed, replay, speed: 4, timeMs: 0, units: 'metric', dark: true, online: true,
      onDone: () => {}, onClose: () => {},
    }))
    expect(html).toContain('Share replay clip')
    expect(html).toContain('9:16 portrait clip')
    expect(html).toContain('4× replay speed (7.5 s) with an activity summary at the end (10 s total)')
    expect(html).toContain('1080 × 1920')
    expect(html).toContain('30 fps')
    expect(html).toContain('+ 2.5 s summary')
    expect(html).toContain('Edit replay parts')
    expect(html).toContain('All shown')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-controls=')
    expect(html).toContain('Making the clip preview…')
    expect(html).toContain('Preparing…')
    expect(html).toContain('Cancel')
    expect(html).toContain('Made on this device and never uploaded.')
    expect(html).toContain('which can reveal where you live or work.')
    expect(html).toContain('aria-busy="true"')
  })

  it('handles a run without a replay timeline', () => {
    const { activity, processed } = replayFixture()
    const html = renderToString(createElement(ShareReplayDialog, {
      activity, processed, replay: null, speed: 4, timeMs: 0, units: 'metric', dark: false, online: false,
      onDone: () => {}, onClose: () => {},
    }))
    expect(html).toContain('This run has no route replay to share.')
    expect(html).toContain('Close')
    expect(html).not.toContain('Edit replay parts')
    expect(html).toContain('Made on this device and never uploaded.')
  })

  it('lazily captures the map and offers video share/download with still fallback', () => {
    expect(dialogSource).toContain("await import('../snapshot/mapCapture')")
    expect(dialogSource).not.toContain("import { captureRouteMap } from '../snapshot/mapCapture'")
    expect(dialogSource).toContain('captureRouteMap({')
    expect(dialogSource).toContain('MAPS_ENABLED && online')
    expect(dialogSource).toContain('route-only')
    expect(dialogSource).toContain('recordReplayClip({')
    expect(dialogSource).toContain('renderReplayClipStill({')
    expect(dialogSource).toContain('canRecordReplayClip()')
    expect(dialogSource).toContain('shareFile(deliverable')
    expect(dialogSource).toContain('saveFile(deliverable')
    expect(dialogSource).toContain('canShareFiles(deliverable)')
    expect(dialogSource).toContain('Recording the clip…')
    expect(dialogSource).toContain('role="progressbar"')
    expect(dialogSource).toContain('<video')
    expect(dialogSource).toContain('playsInline')
    expect(dialogSource).toContain('Download clip')
    expect(dialogSource).toContain('Share clip…')
    expect(dialogSource).toContain('Share or save clip')
    expect(dialogSource).toContain('Video recording isn’t available on this device')
    expect(dialogSource).toContain('URL.revokeObjectURL')
    expect(dialogSource).toContain('abortRef.current?.abort()')
    expect(recorderSource).toContain("extension: 'mp4'")
    expect(recorderSource).toContain("video/webm")

    // The preview plays once and stops at the end: no loop attribute, explicit pause.
    const videoStart = dialogSource.indexOf('<video')
    const videoTag = dialogSource.slice(videoStart, dialogSource.indexOf('/>', videoStart) + 2)
    expect(videoStart).toBeGreaterThanOrEqual(0)
    expect(videoTag).toContain('controls')
    expect(videoTag).toContain('onEnded')
    expect(videoTag).toContain('event.currentTarget.pause()')
    expect(videoTag).not.toContain('loop')
    expect(videoTag).not.toContain('autoPlay')
  })

  it('lets the user edit which parts appear, remembering the choice locally', () => {
    expect(dialogSource).toContain("import { readReplayClipParts, writeReplayClipParts } from './replayClipPrefs'")
    expect(dialogSource).toContain('useState<ReplayClipParts>(() => readReplayClipParts())')
    expect(dialogSource).toContain('buildReplayClipModel({ activity, processed, replay, units, dark, speed, parts })')
    expect(dialogSource).toContain('REPLAY_CLIP_PART_OPTIONS')
    expect(dialogSource).toContain('Edit replay parts')
    expect(dialogSource).toContain('aria-expanded={editing}')
    expect(dialogSource).toContain('aria-controls={editPanelId}')
    expect(dialogSource).toContain('<fieldset')
    expect(dialogSource).toContain('type="checkbox"')
    expect(dialogSource).toContain('checked={parts[option.id]}')
    expect(dialogSource).toContain('updatePart(option.id, event.target.checked)')
    expect(dialogSource).toContain('writeReplayClipParts(next)')
    expect(dialogSource).toContain('Show all parts')
    expect(dialogSource).toContain('clearRecorded()')
    expect(dialogSource).toContain('setRecorded(null)')
    expect(dialogSource).toContain('disabled={recording || busy}')
    expect(dialogSource).toContain('mapCacheRef')
    expect(dialogSource).toContain('option.group === \'replay\'')
    expect(dialogSource).toContain('option.group === \'summary\'')
    expect(modelSource).toContain('Activity summary at the end')
    expect(modelSource).toContain('Extra summary stats')
    expect(modelSource).toContain('Trakio header')
    expect(modelSource).toContain('Made with Trakio footer')
    expect(modelSource).toContain('Recorded in browser text')
  })

  it('is lazily loaded by the run detail page and wired through the view', () => {
    expect(pageSource).toContain("const ShareReplayDialog = lazy(() => import('../replayShare/ShareReplayDialog'))")
    expect(pageSource).toContain("dialog === 'replayShare'")
    expect(pageSource).toContain('speed={replayShare.speed}')
    expect(pageSource).toContain('timeMs={replayShare.timeMs}')
    expect(pageSource).toContain('onShareReplay={(info) => {')
    expect(pageSource).toContain('units={units}')
    expect(pageSource).toContain("dark={theme === 'dark'}")
    expect(pageSource).toContain('online={online}')
    expect(viewSource).toContain('onShare={shareReplay}')
    expect(viewSource).toContain('speed: replayState.speed, timeMs: replayState.timeMs')
    expect(viewSource).toContain('void fullscreen.exit().then(')
  })
})
