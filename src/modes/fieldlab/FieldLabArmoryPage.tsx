import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import { useMode } from '../ModeContext'
import { useLibraryBrowser, type ModeExercise } from '../data'
import { ExerciseDetailDialog } from '../ui'
import { muscleName } from '../muscles'
import { cx, pad2 } from '../format'
import { activeExperiment, useLabState, type ArmTag } from './storage'

const TAG_OPTIONS: ReadonlyArray<{ value: ArmTag; letter: string }> = [
  { value: 'A', letter: 'A' },
  { value: 'B', letter: 'B' },
  { value: 'both', letter: 'A+B' },
]

export function FieldLabArmoryPage() {
  const { userId } = useMode()
  const [lab, updateLab] = useLabState(userId)
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const active = activeExperiment(lab)
  const tags = useMemo(
    () => (active ? lab.tags[active.id] ?? {} : {}),
    [active, lab.tags],
  )

  const tagCounts = useMemo(() => {
    let a = 0
    let b = 0
    let both = 0
    for (const tag of Object.values(tags)) {
      if (tag === 'A') a += 1
      else if (tag === 'B') b += 1
      else both += 1
    }
    return { a, b, both }
  }, [tags])

  const setTag = (exerciseId: number, tag: ArmTag | null) => {
    if (!active) return
    updateLab(prev => {
      const current = { ...(prev.tags[active.id] ?? {}) }
      if (tag === null) delete current[String(exerciseId)]
      else current[String(exerciseId)] = tag
      return { ...prev, tags: { ...prev.tags, [active.id]: current } }
    })
  }

  const tagOf = (exerciseId: number): ArmTag | undefined => tags[String(exerciseId)]

  return (
    <article className="fl-page" aria-labelledby="fl-armory-title">
      <header className="fl-pagehead">
        <div>
          <p className="fl-kicker">Armory · specimen catalogue</p>
          <h1 id="fl-armory-title" className="fl-display">
            The Armory.
          </h1>
          <p className="fl-lede">
            {active
              ? `Assign exercises to “${active.name}” so each arm has its own specimens. Tags are saved to your account under this experiment.`
              : 'Browse the exercise library. Start an experiment to tag specimens for Arm A, Arm B or both.'}
          </p>
        </div>
        {active ? (
          <dl className="fl-pagehead__stats fl-pagehead__stats--tags">
            <div><dt>Arm A</dt><dd>{tagCounts.a}</dd></div>
            <div><dt>Arm B</dt><dd>{tagCounts.b}</dd></div>
            <div><dt>Both</dt><dd>{tagCounts.both}</dd></div>
          </dl>
        ) : null}
      </header>

      {active ? (
        <div className="fl-tagkey" role="note">
          <span className="fl-tagkey__item"><i className="fl-tagstamp fl-tagstamp--a">A</i> {active.armA}</span>
          <span className="fl-tagkey__item"><i className="fl-tagstamp fl-tagstamp--b">B</i> {active.armB}</span>
          <span className="fl-tagkey__item"><i className="fl-tagstamp fl-tagstamp--both">A+B</i> Both arms</span>
          <span className="fl-note fl-note--tiny">Click an active tag again to clear it.</span>
        </div>
      ) : (
        <div className="fl-banner" role="note">
          <div>
            <b>No active experiment.</b> Tags are stored per experiment, so open one before assigning specimens.
          </div>
          <Link to="/fieldlab" className="fl-btn fl-btn--small">Go to Experiment →</Link>
        </div>
      )}

      <div className="fl-toolbar">
        <label className="fl-search">
          <span className="fl-label">Search the armory</span>
          <input
            type="search"
            value={library.query}
            onChange={(event) => library.setQuery(event.target.value)}
            placeholder="e.g. press, hamstrings, plank…"
          />
        </label>
        <div className="fl-chips" role="group" aria-label="Filter by exercise type">
          <button
            type="button"
            className={cx('fl-chip', library.type === '' && 'is-on')}
            aria-pressed={library.type === ''}
            onClick={() => library.setType('')}
          >
            All types
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              className={cx('fl-chip', library.type === value && 'is-on')}
              aria-pressed={library.type === value}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            className={cx('fl-chip fl-chip--star', library.favouritesOnly && 'is-on')}
            aria-pressed={library.favouritesOnly}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ Favourites
          </button>
        </div>
      </div>

      <div className="fl-resultline" aria-live="polite">
        <span>
          {library.list.isPending
            ? 'Loading specimens…'
            : library.total === 0
              ? 'No specimens match.'
              : `Showing ${library.rangeStart}–${library.rangeEnd} of ${library.total} specimens`}
        </span>
        {library.filtered ? (
          <button type="button" className="fl-link" onClick={library.clear}>Clear filters</button>
        ) : null}
      </div>

      {library.list.isError ? (
        <div className="fl-errorcard" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => void library.list.refetch()}>
            Try again
          </button>
        </div>
      ) : library.list.isPending ? (
        <div className="fl-cards" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="fl-card fl-skeleton" />)}
        </div>
      ) : library.items.length === 0 ? (
        <div className="fl-card fl-emptyfl">
          <p className="fl-note">Nothing in the library matches those filters.</p>
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={library.clear}>Clear filters</button>
        </div>
      ) : (
        <ul className="fl-cards">
          {library.items.map(exercise => {
            const tag = tagOf(exercise.id)
            return (
              <li key={exercise.id} className={cx('fl-card fl-specimen', tag && `fl-specimen--${tag}`)}>
                <div className="fl-specimen__top">
                  <span className="fl-specimen__id">SPECIMEN {pad2(exercise.id % 100)}</span>
                  {tag ? (
                    <span className={cx('fl-tagstamp', tag === 'A' && 'fl-tagstamp--a', tag === 'B' && 'fl-tagstamp--b', tag === 'both' && 'fl-tagstamp--both')}>
                      {tag === 'both' ? 'A+B' : tag}
                      {active ? ` · ${tag === 'both' ? 'Both arms' : tag === 'A' ? active.armA : active.armB}` : ''}
                    </span>
                  ) : (
                    <span className="fl-specimen__id fl-specimen__id--plain">UNTAGGED</span>
                  )}
                </div>
                <button type="button" className="fl-specimen__name" onClick={() => setDetail(exercise)}>
                  {exercise.name}
                </button>
                <p className="fl-specimen__meta">
                  {exercise.typeLabel}
                  {exercise.muscleAreas.length > 0 ? ` · ${exercise.muscleAreas.slice(0, 2).map(muscleName).join(' / ')}` : ''}
                </p>
                <div className="fl-specimen__foot">
                  <span className="fl-dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                  <div className="fl-specimen__foot-actions">
                    <button
                      type="button"
                      className="fl-btn fl-btn--ghost fl-btn--small"
                      onClick={() => setDetail(exercise)}
                      aria-label={`Open details for ${exercise.name}`}
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      className={cx('fl-star', exercise.isFavourite && 'is-on')}
                      onClick={() => library.favourite(exercise)}
                      aria-pressed={exercise.isFavourite}
                      aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                    >
                      {exercise.isFavourite ? '★' : '☆'}
                    </button>
                  </div>
                </div>
                {active ? (
                  <div className="fl-tagrow" role="group" aria-label={`Tag ${exercise.name} for the active experiment`}>
                    <span className="fl-label">Tag for</span>
                    {TAG_OPTIONS.map(option => {
                      const on = tag === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={cx('fl-tagbtn', `fl-tagbtn--${option.value.toLowerCase()}`, on && 'is-on')}
                          aria-pressed={on}
                          aria-label={`Tag ${exercise.name} for ${option.value === 'both' ? 'both arms' : `Arm ${option.value}${option.value === 'A' ? `, ${active.armA}` : `, ${active.armB}`}`}`}
                          onClick={() => setTag(exercise.id, on ? null : option.value)}
                        >
                          {option.value === 'A' ? `A · ${active.armA}` : option.value === 'B' ? `B · ${active.armB}` : 'Both'}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="fl-pager fl-pager--bottom" role="group" aria-label="Armory pages">
          <button
            type="button"
            className="fl-btn fl-btn--ghost fl-btn--small"
            onClick={() => library.setPage(library.page - 1)}
            disabled={library.page <= 1}
          >
            ← Prev
          </button>
          <span className="fl-pagenum">Page {library.page} of {library.totalPages}</span>
          <button
            type="button"
            className="fl-btn fl-btn--ghost fl-btn--small"
            onClick={() => library.setPage(library.page + 1)}
            disabled={library.page >= library.totalPages}
          >
            Next →
          </button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}
