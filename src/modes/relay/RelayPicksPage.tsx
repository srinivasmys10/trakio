import { useMemo, useState } from 'react'
import { useRecentlyDone } from '../../hooks/useRecentlyDone'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import { useMode } from '../ModeContext'
import { useLibraryBrowser, useWeekPlan, type ModeExercise } from '../data'
import { ExerciseDetailDialog } from '../ui'
import { muscleName } from '../muscles'
import { cx, fmt, pad2, plural } from '../format'

const PAGE_SIZE = 9

type PickSort = 'picks' | 'az'

interface PickInfo {
  score: number
  reasons: string[]
  pick: boolean
}

function reasonList(info: PickInfo): string[] {
  return info.reasons
}

export function RelayPicksPage() {
  const { today } = useMode()
  const library = useLibraryBrowser(10000)
  const plan = useWeekPlan(today)
  const recentlyDone = useRecentlyDone(today)
  const [sort, setSort] = useState<PickSort>('picks')
  const [localPage, setLocalPage] = useState(1)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const { plannedIds, doneIds } = useMemo(() => {
    const planned = new Set<number>()
    const done = new Set<number>()
    for (const day of plan.days) {
      for (const slot of day.slots) {
        planned.add(slot.exercise.id)
        if (slot.done) done.add(slot.exercise.id)
      }
    }
    return { plannedIds: planned, doneIds: done }
  }, [plan.days])

  const pickInfo = useMemo(() => {
    const map = new Map<number, PickInfo>()
    for (const exercise of library.all) {
      const reasons: string[] = []
      let score = 0
      if (exercise.isFavourite) {
        score += 3
        reasons.push('Favourite')
      }
      const recentDate = recentlyDone.get(exercise.id)
      if (recentDate) {
        score += 3
        reasons.push(`Done ${fmt(recentDate, { day: 'numeric', month: 'short' })}`)
      }
      if (doneIds.has(exercise.id)) {
        score += 2
        reasons.push('Completed in this week’s plan')
      }
      if (plannedIds.has(exercise.id)) {
        score += 1
        if (!doneIds.has(exercise.id)) reasons.push('On this week’s plan')
      }
      map.set(exercise.id, { score, reasons, pick: score >= 3 })
    }
    return map
  }, [library.all, recentlyDone, plannedIds, doneIds])

  const sorted = useMemo(() => {
    const items = [...library.items]
    if (sort === 'picks') {
      items.sort((a, b) => {
        const diff = (pickInfo.get(b.id)?.score ?? 0) - (pickInfo.get(a.id)?.score ?? 0)
        return diff !== 0 ? diff : a.name.localeCompare(b.name)
      })
    } else {
      items.sort((a, b) => a.name.localeCompare(b.name))
    }
    return items
  }, [library.items, pickInfo, sort])

  const total = sorted.length
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(localPage, totalPages)
  const pageItems = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const pickCount = library.all.filter(ex => pickInfo.get(ex.id)?.pick).length
  const favouriteCount = library.all.filter(ex => ex.isFavourite).length
  const recentCount = library.all.filter(ex => recentlyDone.has(ex.id)).length

  const resetPage = () => setLocalPage(1)
  const onQuery = (value: string) => { library.setQuery(value); resetPage() }
  const onType = (value: typeof library.type) => { library.setType(value); resetPage() }
  const onFavouritesOnly = () => { library.setFavouritesOnly(!library.favouritesOnly); resetPage() }
  const clearAll = () => { library.clear(); resetPage(); setSort('picks') }

  return (
    <article className="rl-page" aria-labelledby="rl-picks-title">
      <header className="rl-hero">
        <div className="rl-hero__copy">
          <p className="rl-kicker">Local Picks · ranked from your own training</p>
          <h1 id="rl-picks-title" className="rl-display">
            Picked by
            <br />
            <em>your own habits.</em>
          </h1>
          <p className="rl-lede">
            No invented crew-wide stats here — teammates never sign in. Local Picks ranks the exercise library from what you
            actually favourite, finish in this week’s plan, and have done in the last seven days. It’s your notebook, not a crowd.
          </p>
        </div>
        <dl className="rl-scoreboard">
          <div><dt>In the picks</dt><dd>{pickCount}<small>moves</small></dd></div>
          <div><dt>Favourites</dt><dd>{favouriteCount}</dd></div>
          <div><dt>Done this week</dt><dd>{recentCount}</dd></div>
        </dl>
      </header>

      <div className="rl-picksbar">
        <label className="rl-search">
          <span className="rl-sr">Search exercises</span>
          <input
            type="search"
            value={library.query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search moves, muscles…"
          />
        </label>
        <div className="rl-chips" role="group" aria-label="Filter by exercise type">
          <button
            type="button"
            className={cx('rl-chip', library.type === '' && 'is-on')}
            aria-pressed={library.type === ''}
            onClick={() => onType('')}
          >
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              className={cx('rl-chip', library.type === value && 'is-on')}
              aria-pressed={library.type === value}
              onClick={() => onType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            className={cx('rl-chip rl-chip--star', library.favouritesOnly && 'is-on')}
            aria-pressed={library.favouritesOnly}
            onClick={onFavouritesOnly}
          >
            ★ Favourites
          </button>
        </div>
        <div className="rl-sort" role="group" aria-label="Sort picks">
          <button
            type="button"
            className={cx('rl-sort__btn', sort === 'picks' && 'is-on')}
            aria-pressed={sort === 'picks'}
            onClick={() => { setSort('picks'); resetPage() }}
          >
            Pick ranking
          </button>
          <button
            type="button"
            className={cx('rl-sort__btn', sort === 'az' && 'is-on')}
            aria-pressed={sort === 'az'}
            onClick={() => { setSort('az'); resetPage() }}
          >
            A–Z
          </button>
        </div>
      </div>

      <div className="rl-resultline" aria-live="polite">
        <span>
          {library.list.isPending
            ? 'Reading your library…'
            : total === 0
              ? 'No exercises match those filters.'
              : `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(total, safePage * PAGE_SIZE)} of ${plural(total, 'exercise')}`}
        </span>
        {library.filtered ? (
          <button type="button" className="rl-link" onClick={clearAll}>Clear filters</button>
        ) : null}
      </div>

      {library.list.isError ? (
        <div className="rl-card rl-error" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="rl-btn rl-btn--small" onClick={() => void library.list.refetch()}>Try again</button>
        </div>
      ) : library.list.isPending ? (
        <div className="rl-picks" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="rl-card rl-skeleton" />)}
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rl-card rl-empty">
          <p className="rl-empty__title">Nothing picked here yet.</p>
          <p className="rl-note">Try a different search, or clear the filters to see the whole library.</p>
          <button type="button" className="rl-btn rl-btn--small" onClick={clearAll}>Show all exercises</button>
        </div>
      ) : (
        <ul className="rl-picks">
          {pageItems.map(exercise => {
            const info = pickInfo.get(exercise.id) ?? { score: 0, reasons: [], pick: false }
            const recentDate = recentlyDone.get(exercise.id)
            return (
              <li key={exercise.id} className={cx('rl-card rl-pick', info.pick && 'is-pick')}>
                <div className="rl-pick__top">
                  <span className="rl-pick__no">No. {pad2(exercise.id % 100)}</span>
                  {info.pick ? (
                    <span className="rl-pick__stamp">★ Local pick</span>
                  ) : (
                    <span className="rl-pick__stamp rl-pick__stamp--plain">In the library</span>
                  )}
                </div>
                <button type="button" className="rl-pick__name" onClick={() => setDetail(exercise)}>
                  {exercise.name}
                </button>
                <p className="rl-pick__meta">
                  {exercise.typeLabel}
                  {exercise.muscleAreas.length > 0 ? ` · ${exercise.muscleAreas.slice(0, 2).map(muscleName).join(' / ')}` : ''}
                </p>
                {info.reasons.length > 0 ? (
                  <ul className="rl-pick__reasons" aria-label={`Why this is picked for ${exercise.name}`}>
                    {reasonList(info).map(reason => <li key={reason}>{reason}</li>)}
                  </ul>
                ) : (
                  <p className="rl-pick__quiet">
                    {recentDate ? `Last done ${fmt(recentDate, { day: 'numeric', month: 'short' })}` : 'Not picked yet — favourite it or finish it in a session.'}
                  </p>
                )}
                <div className="rl-pick__foot">
                  <span className="rl-pick__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                  <div className="rl-pick__actions">
                    <button
                      type="button"
                      className="rl-btn rl-btn--ghost rl-btn--small"
                      onClick={() => setDetail(exercise)}
                      aria-label={`Details for ${exercise.name}`}
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      className={cx('rl-star', exercise.isFavourite && 'is-on')}
                      aria-pressed={exercise.isFavourite}
                      aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                      onClick={() => library.favourite(exercise)}
                    >
                      {exercise.isFavourite ? '★' : '☆'}
                    </button>
                  </div>
                </div>
                <div className="rl-pick__score" aria-label={`Pick score ${info.score}`}>
                  <span>Pick score</span>
                  <i aria-hidden="true"><b style={{ width: `${Math.min(100, (info.score / 9) * 100)}%` }} /></i>
                  <em>{info.score}</em>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="rl-pager" role="group" aria-label="Local Picks pages">
          <button
            type="button"
            className="rl-btn rl-btn--ghost rl-btn--small"
            onClick={() => setLocalPage(Math.max(1, safePage - 1))}
            disabled={safePage <= 1}
          >
            ← Prev
          </button>
          <span className="rl-pagenum">Page {safePage} of {totalPages}</span>
          <button
            type="button"
            className="rl-btn rl-btn--ghost rl-btn--small"
            onClick={() => setLocalPage(Math.min(totalPages, safePage + 1))}
            disabled={safePage >= totalPages}
          >
            Next →
          </button>
        </div>
      ) : null}

      <p className="rl-note rl-note--tiny rl-footnote">
        Pick logic: favourite +3 · done in the last 7 days +3 · completed in this week’s plan +2 · on this week’s plan +1. Derived
        only from your real Trakio activity and favourites. <strong>+3 or more</strong> earns the Local Pick stamp.
        {plan.week.isError ? ' Your plan could not load, so plan-based reasons are paused.' : ''}
      </p>

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}
