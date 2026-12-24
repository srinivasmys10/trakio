import { useMemo, useState } from 'react'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import { useMode } from '../ModeContext'
import { useLibraryBrowser, useWeekPlan, type ModeExercise } from '../data'
import { ExerciseDetailDialog } from '../ui'
import { muscleName } from '../muscles'
import { cx, fmt, pad2, plural } from '../format'
import {
  daysSince,
  lastPerformedISO,
  useLastPerformedHistory,
  type LastPerformedHistory,
} from './longGameData'

const PAGE_SIZE = 9

type DueSort = 'due' | 'az'
type DueFilter = 'all' | 'due' | 'recent' | 'never'
type DueStatus = 'never' | 'due' | 'soon' | 'recent' | 'unknown'

interface DueInfo {
  status: DueStatus
  label: string
  lastDate: string | null
  days: number | null
  planned: boolean
}

function dueInfoFor(
  exerciseId: number,
  history: LastPerformedHistory,
  today: string,
  planned: boolean,
): DueInfo {
  if (history.loading) {
    return { status: 'unknown', label: 'Checking history…', lastDate: null, days: null, planned }
  }
  if (history.unavailable) {
    return { status: 'unknown', label: 'History unavailable', lastDate: null, days: null, planned }
  }
  const raw = history.map?.get(exerciseId) ?? null
  if (!raw) {
    return { status: 'never', label: 'Never done', lastDate: null, days: null, planned }
  }
  const iso = lastPerformedISO(raw)
  if (!iso) {
    return { status: 'unknown', label: 'Last done date unavailable', lastDate: null, days: null, planned }
  }
  const days = daysSince(iso, today)
  const label = days === 0 ? 'Last done today' : days === 1 ? 'Last done yesterday' : `Last done ${days} days ago`
  if (days <= 7) return { status: 'recent', label, lastDate: iso, days, planned }
  if (days >= 14) return { status: 'due', label, lastDate: iso, days, planned }
  return { status: 'soon', label, lastDate: iso, days, planned }
}

function matchesFilter(info: DueInfo, filter: DueFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'never') return info.status === 'never'
  if (filter === 'due') return info.status === 'due' || info.status === 'never'
  return info.status === 'recent'
}

export function LongGameDuePage() {
  const { today } = useMode()
  const library = useLibraryBrowser(10000)
  const plan = useWeekPlan(today)
  const history = useLastPerformedHistory()
  const [sort, setSort] = useState<DueSort>('due')
  const [filter, setFilter] = useState<DueFilter>('all')
  const [localPage, setLocalPage] = useState(1)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const plannedIds = useMemo(() => {
    const ids = new Set<number>()
    for (const day of plan.days) {
      for (const slot of day.slots) ids.add(slot.exercise.id)
    }
    return ids
  }, [plan.days])

  const infoById = useMemo(() => {
    const map = new Map<number, DueInfo>()
    for (const exercise of library.all) {
      map.set(exercise.id, dueInfoFor(exercise.id, history, today, plannedIds.has(exercise.id)))
    }
    return map
  }, [library.all, history, today, plannedIds])

  const visible = useMemo(() => {
    const items = library.items.filter(exercise => {
      const info = infoById.get(exercise.id)
      return info ? matchesFilter(info, filter) : filter === 'all'
    })
    const fallback: DueInfo = { status: 'unknown', label: '', lastDate: null, days: null, planned: false }
    items.sort((a, b) => {
      if (sort === 'az') return a.name.localeCompare(b.name)
      const infoA = infoById.get(a.id) ?? fallback
      const infoB = infoById.get(b.id) ?? fallback
      const aUnknown = infoA.status === 'unknown'
      const bUnknown = infoB.status === 'unknown'
      if (aUnknown !== bUnknown) return aUnknown ? 1 : -1
      if (aUnknown && bUnknown) return a.name.localeCompare(b.name)
      const aNever = infoA.status === 'never'
      const bNever = infoB.status === 'never'
      if (aNever !== bNever) return aNever ? -1 : 1
      if (aNever && bNever) {
        if (infoA.planned !== infoB.planned) return infoA.planned ? -1 : 1
        return a.name.localeCompare(b.name)
      }
      const diff = (infoB.days ?? 0) - (infoA.days ?? 0)
      if (diff !== 0) return diff
      return a.name.localeCompare(b.name)
    })
    return items
  }, [library.items, infoById, filter, sort])

  const total = visible.length
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(localPage, totalPages)
  const pageItems = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const allInfos = useMemo(
    () => library.all.map(exercise => infoById.get(exercise.id)).filter((info): info is DueInfo => Boolean(info)),
    [library.all, infoById],
  )
  const dueCount = allInfos.filter(info => info.status === 'due' || info.status === 'never').length
  const neverCount = allInfos.filter(info => info.status === 'never').length
  const recentCount = allInfos.filter(info => info.status === 'recent').length

  const resetPage = () => setLocalPage(1)
  const onQuery = (value: string) => { library.setQuery(value); resetPage() }
  const onType = (value: typeof library.type) => { library.setType(value); resetPage() }
  const onFavouritesOnly = () => { library.setFavouritesOnly(!library.favouritesOnly); resetPage() }
  const onFilter = (value: DueFilter) => { setFilter(value); resetPage() }
  const onSort = (value: DueSort) => { setSort(value); resetPage() }
  const clearAll = () => {
    library.clear()
    setFilter('all')
    setSort('due')
    resetPage()
  }

  const loading = library.list.isPending || (library.all.length > 0 && history.loading)
  const filteredActive = library.filtered || filter !== 'all'

  return (
    <article className="lg-page" aria-labelledby="lg-due-title">
      <header className="lg-hero">
        <div className="lg-hero__copy">
          <p className="lg-kicker">Due Again · the library by memory</p>
          <h1 id="lg-due-title" className="lg-display">
            What has waited
            <br />
            <em>long enough?</em>
          </h1>
          <p className="lg-lede">
            The library, ordered by how long it has been since you last trained each exercise. Never-done moves to the top, old
            favourites rise back up, and anything you have worked in the last seven days settles down the page.
          </p>
        </div>
        <dl className="lg-ledger">
          <div><dt>Due now</dt><dd>{dueCount}</dd></div>
          <div><dt>Never done</dt><dd>{neverCount}</dd></div>
          <div><dt>Recent · 7 days</dt><dd>{recentCount}</dd></div>
        </dl>
      </header>

      {history.unavailable ? (
        <div className="lg-error" role="status">
          <p>Last-done history could not be loaded, so recency cannot be shown here. Exercising ordering falls back to A–Z until it is available.</p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      ) : null}

      <section className="lg-filters" aria-label="Due Again filters">
        <label className="lg-search">
          <span className="lg-label">Search the stacks</span>
          <input
            type="search"
            value={library.query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search exercises or muscles…"
          />
        </label>
        <div className="lg-filtergroup" role="group" aria-label="Filter by exercise type">
          <span className="lg-label">Type</span>
          <div className="lg-chips">
            <button
              type="button"
              className={cx('lg-chip', library.type === '' && 'is-on')}
              aria-pressed={library.type === ''}
              onClick={() => onType('')}
            >
              All types
            </button>
            {EXERCISE_TYPES.map(value => (
              <button
                key={value}
                type="button"
                className={cx('lg-chip', library.type === value && 'is-on')}
                aria-pressed={library.type === value}
                onClick={() => onType(value)}
              >
                {EXERCISE_TYPE_LABELS[value].label}
              </button>
            ))}
          </div>
        </div>
        <div className="lg-filtergroup" role="group" aria-label="Filter by recency">
          <span className="lg-label">Due</span>
          <div className="lg-chips">
            <button type="button" className={cx('lg-chip', filter === 'all' && 'is-on')} aria-pressed={filter === 'all'} onClick={() => onFilter('all')}>
              Everything
            </button>
            <button type="button" className={cx('lg-chip', filter === 'due' && 'is-on')} aria-pressed={filter === 'due'} onClick={() => onFilter('due')}>
              Due now
            </button>
            <button type="button" className={cx('lg-chip', filter === 'recent' && 'is-on')} aria-pressed={filter === 'recent'} onClick={() => onFilter('recent')}>
              Recently done
            </button>
            <button type="button" className={cx('lg-chip', filter === 'never' && 'is-on')} aria-pressed={filter === 'never'} onClick={() => onFilter('never')}>
              Never done
            </button>
            <button
              type="button"
              className={cx('lg-chip lg-chip--star', library.favouritesOnly && 'is-on')}
              aria-pressed={library.favouritesOnly}
              onClick={onFavouritesOnly}
            >
              ★ Favourites
            </button>
          </div>
        </div>
        <div className="lg-sort" role="group" aria-label="Order the library">
          <button type="button" className={cx('lg-sort__btn', sort === 'due' && 'is-on')} aria-pressed={sort === 'due'} onClick={() => onSort('due')}>
            Most due first
          </button>
          <button type="button" className={cx('lg-sort__btn', sort === 'az' && 'is-on')} aria-pressed={sort === 'az'} onClick={() => onSort('az')}>
            A–Z
          </button>
        </div>
      </section>

      <div className="lg-resultline" aria-live="polite">
        <span>
          {loading
            ? 'Reading your training history…'
            : total === 0
              ? 'No exercises on this page of the stacks.'
              : `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(total, safePage * PAGE_SIZE)} of ${plural(total, 'exercise')}`}
        </span>
        {filteredActive ? (
          <button type="button" className="lg-link" onClick={clearAll}>Clear filters</button>
        ) : null}
      </div>

      {library.list.isError ? (
        <div className="lg-error" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void library.list.refetch()}>Try again</button>
        </div>
      ) : loading ? (
        <div className="lg-duegrid" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="lg-panel lg-duecard lg-skeleton" />)}
        </div>
      ) : pageItems.length === 0 ? (
        <div className="lg-panel lg-empty">
          <p className="lg-empty__title">{filter === 'never' ? 'You have tried everything here.' : 'Nothing due in this stack.'}</p>
          <p className="lg-note">
            {filter === 'never'
              ? 'Every matching exercise has at least one logged session. Try “Recently done” for what has been fresh lately.'
              : 'Try loosening the recency filter, or clear everything to see the full library again.'}
          </p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={clearAll}>Show the whole library</button>
        </div>
      ) : (
        <ul className="lg-duegrid">
          {pageItems.map(exercise => {
            const info = infoById.get(exercise.id) ?? {
              status: 'unknown', label: 'Checking history…', lastDate: null, days: null, planned: false,
            }
            const statusWord = info.status === 'never'
              ? 'Never done'
              : info.status === 'due'
                ? 'Due again'
                : info.status === 'recent'
                  ? 'Recently'
                  : info.status === 'soon'
                    ? 'In rotation'
                    : 'History'
            return (
              <li key={exercise.id} className={cx('lg-panel lg-duecard', `is-${info.status}`, exercise.isFavourite && 'is-favourite')}>
                <div className="lg-duecard__top">
                  <span className="lg-duecard__no">No. {pad2(exercise.id % 100)}</span>
                  <span className={cx('lg-status', `lg-status--${info.status}`)}>{statusWord}</span>
                </div>
                <button type="button" className="lg-duecard__name" onClick={() => setDetail(exercise)}>
                  {exercise.name}
                </button>
                <p className="lg-duecard__meta">
                  {exercise.typeLabel}
                  {exercise.muscleAreas.length > 0 ? ` · ${exercise.muscleAreas.slice(0, 2).map(muscleName).join(' / ')}` : ''}
                </p>
                <p className="lg-duecard__recency">
                  <span className={cx('lg-duecard__dot', `is-${info.status}`)} aria-hidden="true" />
                  {info.label}
                  {info.lastDate ? <em> · {fmt(info.lastDate, { day: 'numeric', month: 'short', year: 'numeric' })}</em> : null}
                </p>
                {info.planned ? (
                  <p className="lg-duecard__planned">On this week’s plan</p>
                ) : (
                  <p className="lg-duecard__planned lg-duecard__planned--quiet">Not on this week’s plan</p>
                )}
                <div className="lg-duecard__foot">
                  <span className="lg-duecard__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                  <div className="lg-duecard__actions">
                    <button
                      type="button"
                      className="lg-btn lg-btn--ghost lg-btn--small"
                      onClick={() => setDetail(exercise)}
                      aria-label={`Details for ${exercise.name}`}
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      className={cx('lg-star', exercise.isFavourite && 'is-on')}
                      aria-pressed={exercise.isFavourite}
                      aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                      onClick={() => library.favourite(exercise)}
                    >
                      {exercise.isFavourite ? '★' : '☆'}
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="lg-pager" role="group" aria-label="Due Again pages">
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => setLocalPage(Math.max(1, safePage - 1))} disabled={safePage <= 1}>
            ← Prev
          </button>
          <span className="lg-pagenum">Page {safePage} of {totalPages}</span>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => setLocalPage(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages}>
            Next →
          </button>
        </div>
      ) : null}

      <p className="lg-note lg-note--tiny lg-footnote">
        How “due” is read: never done, or last done 14+ days ago. “Recently” means last done within 7 days. History comes from your
        real last-performed record; favourites and “on this week’s plan” are supporting marks. No server-side ranking or strangers’
        choices are involved.{plan.week.isError ? ' Your week plan could not load, so plan marks are paused.' : ''}
      </p>

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}
