import Icon from '../../components/Icon'
import { restTimerProgress, restTimerRemainingSec } from '../../lib/restTimer'
import { formatClock } from '../../lib/strengthModel'
import type { RestTimerController } from './useRestTimer'

export function RestTimerBar({ timer, label = 'Rest timer' }: {
  timer: RestTimerController
  label?: string
}) {
  const { state } = timer
  const remaining = restTimerRemainingSec(state)
  const progress = restTimerProgress(state)
  // An idle/reset timer sits at its full duration; only show the bar once a
  // rest has actually been started (running/expired, or paused mid-rest).
  const fullMs = state.durationSec * 1000
  const active = state.running || state.expired || (state.remainingMs > 0 && state.remainingMs < fullMs)
  if (!active) return null
  return (
    <div className={`rest-timer${state.expired ? ' rest-timer--done' : ''}`} role="region" aria-label={label}>
      <div className="rest-timer__head">
        <span className="rest-timer__label">
          <Icon name={state.expired ? 'check' : 'clock'} size={16} />
          {state.expired ? 'Rest complete' : `Rest · ${formatClock(remaining)}`}
        </span>
        <span className="rest-timer__controls">
          <button type="button" className="rest-timer__btn" onClick={() => timer.adjust(-15)} aria-label="Subtract 15 seconds">−15</button>
          <button type="button" className="rest-timer__btn" onClick={() => timer.adjust(15)} aria-label="Add 15 seconds">+15</button>
          {state.running ? (
            <button type="button" className="rest-timer__btn" onClick={timer.pause} aria-label="Pause rest timer"><Icon name="pause" size={15} /></button>
          ) : !state.expired ? (
            <button type="button" className="rest-timer__btn" onClick={timer.resume} aria-label="Resume rest timer"><Icon name="play" size={15} /></button>
          ) : null}
          <button type="button" className="rest-timer__btn rest-timer__btn--skip" onClick={timer.skip}>Skip</button>
        </span>
      </div>
      <div className="rest-timer__track" aria-hidden="true">
        <div className="rest-timer__fill" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <span className="sr-only" aria-live="polite">
        {state.expired ? 'Rest timer finished.' : state.running ? `${remaining} seconds remaining` : 'Rest timer paused'}
      </span>
    </div>
  )
}
