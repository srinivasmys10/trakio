import Icon from '../../../components/Icon'
import { formatClock, formatDistanceKm } from './runDetailModel'
import type { RouteReplay } from './routeReplay'
import { REPLAY_SCRUB_STEPS, REPLAY_SPEEDS, type RouteReplayState } from './useRouteReplay'

// ─── Route replay controls ────────────────────────────────────────────────────
// Compact bar under the route map: play/pause, scrubbable moving-time
// timeline, distance covered, 1× / 2× / 4× / 8× playback speed, share replay
// and a full-screen toggle (available even when Play doesn't auto-expand).

function PlayIcon({ playing }: { playing: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      {playing ? (
        <>
          <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
        </>
      ) : (
        <path d="M8 5.2v13.6L19 12z" fill="currentColor" />
      )}
    </svg>
  )
}

export interface RouteReplayControlsProps {
  replay: RouteReplay
  state: RouteReplayState
  /** Custom play/pause handler (used by the detail page to enter full screen). */
  onPlay?: (trigger: HTMLElement | null) => void
  onShare?: () => void
  fullscreen?: { active: boolean; onToggle: (trigger: HTMLElement | null) => void }
}

export function RouteReplayControls({ replay, state, onPlay, onShare, fullscreen }: RouteReplayControlsProps) {
  const currentS = formatClock(state.timeMs / 1000)
  const totalS = formatClock(replay.durationMs / 1000)
  const distance = formatDistanceKm(state.frame?.distanceM ?? 0)
  const playLabel = state.playing ? 'Pause route replay' : state.atEnd ? 'Replay route from start' : 'Play route replay'
  const fullscreenActive = fullscreen?.active ?? false
  const fullscreenLabel = fullscreenActive ? 'Exit full screen' : 'Full screen replay'
  const scrubValue = replay.durationMs > 0
    ? Math.max(0, Math.min(REPLAY_SCRUB_STEPS, Math.round((state.timeMs / replay.durationMs) * REPLAY_SCRUB_STEPS)))
    : 0

  return (
    <div className="rd-replay" role="group" aria-label="Route replay">
      <div className="rd-replay__controls">
        <button
          type="button"
          className="rd-replay__play"
          aria-label={playLabel}
          title={playLabel}
          onClick={(event) => { if (onPlay) onPlay(event.currentTarget); else state.toggle() }}
        >
          <PlayIcon playing={state.playing} />
        </button>
        <input
          className="rd-replay__range"
          type="range"
          min={0}
          max={REPLAY_SCRUB_STEPS}
          step={1}
          value={scrubValue}
          aria-label="Replay timeline"
          aria-valuetext={`${currentS} of ${totalS}, ${distance}`}
          onChange={event => state.seek((Number(event.target.value) / REPLAY_SCRUB_STEPS) * replay.durationMs)}
        />
        <button
          type="button"
          className="rd-replay__action"
          aria-label="Share replay"
          title="Share replay"
          onClick={() => onShare?.()}
        >
          <Icon name="share" size={18} />
        </button>
        <button
          type="button"
          className={`rd-replay__action${fullscreenActive ? ' is-on' : ''}`}
          aria-label={fullscreenLabel}
          title={fullscreenLabel}
          aria-pressed={fullscreenActive}
          onClick={(event) => fullscreen?.onToggle(event.currentTarget)}
        >
          <Icon name={fullscreenActive ? 'fullscreen-exit' : 'fullscreen'} size={18} />
        </button>
      </div>
      <div className="rd-replay__meta">
        <span className="rd-replay__distance">{distance}</span>
        <span className="rd-replay__time" aria-hidden="true"><b>{currentS}</b> / {totalS}</span>
        <div className="rd-replay__speeds" role="group" aria-label="Replay speed">
          {REPLAY_SPEEDS.map(value => (
            <button
              key={value}
              type="button"
              className={value === state.speed ? 'is-on' : undefined}
              aria-pressed={value === state.speed}
              aria-label={`${value}× replay speed`}
              onClick={() => state.changeSpeed(value)}
            >
              {value}×
            </button>
          ))}
        </div>
      </div>
      {replay.skippedMs >= 1000 ? <p className="rd-replay__note">Pauses and signal gaps are skipped.</p> : null}
    </div>
  )
}
