import { useId, useMemo, useState } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useRecentlyDone } from '../../hooks/useRecentlyDone'
import { useRunningState } from '../running/runningStore'
import { addDays, formatDayMonth } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import { BUILD_FOCUSES, buildFocusLabel, daysAgo, type BuildFocusId } from '../../lib/workoutBuilder'
import { exerciseMuscles } from '../../lib/exerciseMetadata'
import { useGymPlaces } from '../../hooks/useGymPlaces'
import { filterExercisesByPlace } from '../../lib/gymPlaceFilters'
import { MAX_DAY_COUNT, MIN_DAY_COUNT, SPLIT_PRESETS, type MuscleGroup } from '../../lib/weekSplit'
import { WEEKDAYS, type ExerciseLibraryItem, type Weekday } from '../../types'
import Icon from '../../components/Icon'
import { useWeekBuilder } from './useWeekBuilder'
import type { SplitSyncStatus } from './splitStore'
import SavedSplitsBar from './SavedSplitsBar'
import './weekBuilder.css'

// ─── Build my week ────────────────────────────────────────────────────────────
// One panel for the standard planner and every mode. Colours and shapes come
// from --wb-* variables: app tokens by default, the mode's --md-* palette inside
// a mode (see weekBuilder.css).

interface WeekBuilderProps {
  exercises: readonly ExerciseLibraryItem[]
  /** Exercise ids already planned per day. Memoise it. */
  existingByDay: Partial<Record<Weekday, readonly number[]>>
  weekStart: string
  today: string
  saving: boolean
  /** Saves the picks; resolves to how many exercises were added. */
  onAdd: (entries: Array<{ weekday: Weekday; exerciseIds: number[] }>) => Promise<number>
  onClose: () => void
  /** Hide the panel heading when a dialog already shows one. */
  hideTitle?: boolean
}

const SYNC_LABELS: Record<SplitSyncStatus, string> = {
  device: 'Your split is kept on this device.',
  saving: 'Saving your split…',
  saved: 'Your split is saved to your account.',
  error: 'Couldn’t reach your account, so your split is saved on this device for now.',
}

function joinGroups(groups: readonly MuscleGroup[]): string {
  const words = groups.map(group => group.toLowerCase())
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

export default function WeekBuilder({
  exercises, existingByDay, weekStart, today, saving, onAdd, onClose, hideTitle = false,
}: WeekBuilderProps) {
  const { user } = useAuth()
  const running = useRunningState(user?.id ?? null)
  const recentlyDone = useRecentlyDone(today)
  const { places, selectedId: placeId, selectedPlace, setSelectedId: setPlaceId } = useGymPlaces()
  const [strictPlace, setStrictPlace] = useState(false)
  const scopedExercises = useMemo(
    () => filterExercisesByPlace(exercises, selectedPlace, { strict: strictPlace }),
    [exercises, selectedPlace, strictPlace],
  )
  const builder = useWeekBuilder({ exercises: scopedExercises, existingByDay, recentlyDone, weekStart, runPlan: running.plan, owner: user?.id ?? null })
  const byId = useMemo(() => new Map(exercises.map(ex => [ex.id, ex])), [exercises])
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const id = useId()

  const preset = SPLIT_PRESETS.find(item => item.id === builder.presetId) ?? null
  const daysWithPicks = builder.toAdd.length
  const busy = saving || adding

  const add = async () => {
    if (builder.total === 0 || busy) return
    setAdding(true)
    setError(null)
    try {
      const added = await onAdd(builder.toAdd)
      if (added === 0) {
        setError('Nothing was added. Another change may still be saving, so try again.')
        return
      }
      onClose()
    } catch (e) {
      setError(toErrorMessage(e, 'Could not build your week.'))
    } finally {
      setAdding(false)
    }
  }

  const swap = (day: Weekday, index: number, name: string) => {
    setStatus(builder.swap(day, index) ? null : `No other exercise fits ${name}’s slot on ${day}.`)
  }

  return (
    <section className="wb" aria-labelledby={`${id}-title`}>
      <header className="wb-head">
        <h2 id={`${id}-title`} className={hideTitle ? 'sr-only' : 'wb-title'}>Build my week</h2>
        <p className="wb-note">
          Week of {formatDayMonth(weekStart)}. Pick a split, adjust any day, then check the preview before anything is added.
        </p>
      </header>

      <div className="wb-presets" role="group" aria-label="Split">
        {SPLIT_PRESETS.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === builder.presetId}
            className="wb-chip"
            onClick={() => builder.applyPreset(item.id)}
            disabled={busy}
          >
            {item.label}
          </button>
        ))}
        {builder.presetId === null ? <span className="wb-chip wb-chip--static" aria-current="true">Custom</span> : null}
      </div>
      <p className="wb-note">
        {preset ? preset.description : 'Your own split.'}{' '}
        <span role="status">{SYNC_LABELS[builder.syncStatus]}</span>
      </p>

      {places.length > 0 && (
        <div className="wb-places">
          <label className="wb-label" htmlFor={`${id}-place`}>Equipment at</label>
          <select
            id={`${id}-place`}
            value={placeId}
            onChange={event => setPlaceId(event.target.value)}
            disabled={busy}
          >
            <option value="">All places</option>
            {places.map(place => <option key={place.id} value={place.id}>{place.name}</option>)}
          </select>
          {selectedPlace && (
            <label className="wb-place-strict">
              <input
                type="checkbox"
                checked={strictPlace}
                onChange={event => setStrictPlace(event.target.checked)}
                disabled={busy}
              />
              Only exercises with matching equipment
            </label>
          )}
        </div>
      )}

      <SavedSplitsBar owner={user?.id ?? null} split={builder.split} onLoad={builder.loadSplit} busy={busy} />

      {builder.warnings.length > 0 || builder.conflicts.length > 0 ? (
        <ul className="wb-alerts" aria-label="Things to check" aria-live="polite">
          {builder.conflicts.map(conflict => (
            <li key={`run-${conflict.day}`} className="wb-alert wb-alert--run">
              <span>
                <b>{conflict.day}</b> is a heavy legs day {conflict.when === 'same day' ? 'on the same day as' : 'the day before'} your
                {' '}<b>{conflict.run.title}</b> run.
              </span>
              {conflict.swapWith ? (
                <button type="button" className="wb-btn wb-btn--small" onClick={() => builder.moveDay(conflict.day, conflict.swapWith as Weekday)} disabled={busy}>
                  Swap with {conflict.swapWith}
                </button>
              ) : null}
            </li>
          ))}
          {builder.warnings.map(warning => (
            <li key={`overlap-${warning.first}`} className="wb-alert">
              <span>
                <b>{warning.first}</b> and <b>{warning.second}</b> both work {joinGroups(warning.groups)}. Consider a different focus or a rest day between them.
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="wb-days">
        {WEEKDAYS.map((day, index) => {
          const spec = builder.split[day]
          const picks = builder.picks[day]
          const planned = existingByDay[day]?.length ?? 0
          const date = addDays(weekStart, index)
          const fieldId = `${id}-${day}`
          return (
            <li key={day} className={spec.enabled ? 'wb-day' : 'wb-day is-off'}>
              <div className="wb-day__head">
                <label className="wb-switch">
                  <input type="checkbox" checked={spec.enabled} onChange={() => builder.toggleDay(day)} disabled={busy} />
                  <span className="wb-switch__name">{day}</span>
                  <small>{formatDayMonth(date)}</small>
                </label>
                {spec.enabled ? (
                  <div className="wb-day__controls">
                    <select
                      aria-label={`${day} focus`}
                      value={spec.focuses[0]}
                      onChange={event => builder.setFocus(day, 0, event.target.value as BuildFocusId)}
                      disabled={busy}
                    >
                      {BUILD_FOCUSES.map(focus => <option key={focus.id} value={focus.id}>{focus.label}</option>)}
                    </select>
                    <select
                      aria-label={`${day} second focus`}
                      value={spec.focuses[1] ?? ''}
                      onChange={event => builder.setFocus(day, 1, (event.target.value || null) as BuildFocusId | null)}
                      disabled={busy}
                    >
                      <option value="">+ Second focus</option>
                      {BUILD_FOCUSES.filter(focus => focus.id !== spec.focuses[0]).map(focus => (
                        <option key={focus.id} value={focus.id}>{focus.label}</option>
                      ))}
                    </select>
                    <div className="wb-count" role="group" aria-label={`${day} exercise count`}>
                      <button type="button" aria-label={`Fewer exercises on ${day}`} onClick={() => builder.setCount(day, spec.count - 1)} disabled={busy || spec.count <= MIN_DAY_COUNT}><Icon name="minus" size={16} /></button>
                      <output id={`${fieldId}-count`} aria-live="polite">{spec.count}</output>
                      <button type="button" aria-label={`More exercises on ${day}`} onClick={() => builder.setCount(day, spec.count + 1)} disabled={busy || spec.count >= MAX_DAY_COUNT}><Icon name="plus" size={16} /></button>
                    </div>
                    <button type="button" className="wb-btn wb-btn--small" onClick={() => builder.shuffleDay(day)} disabled={busy} aria-label={`Shuffle ${day}`}>
                      <Icon name="shuffle" size={14} /> Shuffle
                    </button>
                  </div>
                ) : null}
              </div>

              {spec.enabled ? (
                picks.length > 0 ? (
                  <ul className="wb-picks" aria-label={`${day}: ${spec.focuses.map(buildFocusLabel).join(' and ')}`}>
                    {picks.map((pick, i) => {
                      const ex = byId.get(pick.exerciseId)
                      if (!ex) return null
                      const last = recentlyDone.get(ex.id)
                      const ago = last ? daysAgo(last, today) : null
                      return (
                        <li key={`${pick.exerciseId}-${i}`} className="wb-pick">
                          <span className="wb-pick__main">
                            <b>{ex.name}</b>
                            <small>
                              {buildFocusLabel(pick.focus)}
                              {exerciseMuscles(ex).length ? ` · ${exerciseMuscles(ex).slice(0, 2).join(', ')}` : ''}
                              {ago !== null ? <span className="wb-recent"> · done {ago === 0 ? 'today' : `${ago}d ago`}</span> : null}
                            </small>
                          </span>
                          <button type="button" className="wb-btn wb-btn--small wb-btn--ghost" onClick={() => swap(day, i, ex.name)} disabled={busy} aria-label={`Swap ${ex.name}`}>
                            <Icon name="repeat" size={14} /> Swap
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="wb-empty">No new exercises match this focus.</p>
                )
              ) : (
                <p className="wb-empty">Rest day</p>
              )}
              {planned > 0 ? <p className="wb-note">{planned} already planned stay as they are.</p> : null}
            </li>
          )
        })}
      </ol>

      {status ? <p className="wb-note" role="status">{status}</p> : null}
      {error ? <p className="wb-error" role="alert">{error}</p> : null}

      <div className="wb-actions">
        <button type="button" className="wb-btn wb-btn--primary" onClick={() => void add()} disabled={busy || builder.total === 0}>
          <Icon name="check" size={15} /> {adding ? 'Adding…' : builder.total === 0 ? 'Nothing to add' : `Add ${builder.total} to ${daysWithPicks} day${daysWithPicks === 1 ? '' : 's'}`}
        </button>
        <button type="button" className="wb-btn" onClick={builder.shuffleWeek} disabled={busy}><Icon name="shuffle" size={15} /> Shuffle week</button>
        <button type="button" className="wb-btn wb-btn--ghost" onClick={onClose} disabled={adding}>Cancel</button>
      </div>
    </section>
  )
}
