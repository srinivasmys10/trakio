import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import { toModeExercise, type ModeExercise } from '../data'
import { ExerciseDetailDialog } from '../ui'
import { CANONICAL_MUSCLES, muscleName } from '../muscles'
import { modePath } from '../registry'
import { cx, pad2 } from '../format'
import { useMode } from '../ModeContext'
import { useGaugeReading } from './useGaugeReading'
import { RECOVERY_TIERS, RECOVERY_TIER_LABELS, SHELF_DESCRIPTIONS, exerciseDemand, recoveryTier, type RecoveryTier } from './model'


// ─── Library: Recovery Shelf ─────────────────────────────────────────────────

const SHELF_TONE: Record<RecoveryTier, 'green' | 'amber' | 'red'> = {
  ready: 'green',
  light: 'amber',
  park: 'red',
}

function ShelfGlyph({ tier, demand }: { tier: RecoveryTier; demand: 'low' | 'medium' | 'high' }) {
  const level = demand === 'high' ? 3 : demand === 'medium' ? 2 : 1
  return (
    <svg viewBox="0 0 86 58" className="gg-shelf-glyph" aria-hidden="true">
      <line x1="8" y1="46" x2="78" y2="46" className="gg-shelf-glyph__base" />
      {[0, 1, 2].map(index => (
        <rect
          key={index}
          x={16 + index * 15}
          y={42 - (12 + index * 8)}
          width="9"
          height={12 + index * 8}
          rx="1.5"
          className={cx('gg-shelf-glyph__bar', index < level && 'is-on', `gg-tone-${SHELF_TONE[tier]}`)}
        />
      ))}
      <circle cx="68" cy="22" r="11" className={cx('gg-shelf-glyph__ring', `gg-tone-${SHELF_TONE[tier]}`)} />
      <path d={tier === 'ready' ? 'M63 22l3.4 3.5L73 18.8' : tier === 'light' ? 'M68 15v8' : 'M63 22h10'} className={cx('gg-shelf-glyph__mark', `gg-tone-${SHELF_TONE[tier]}`)} />
      {tier === 'light' ? (
        <><circle cx="63" cy="22" r="1.5" className={`gg-tone-${SHELF_TONE[tier]} gg-shelf-glyph__dot`} /><circle cx="73" cy="22" r="1.5" className={`gg-tone-${SHELF_TONE[tier]} gg-shelf-glyph__dot`} /></>
      ) : null}
    </svg>
  )
}

export function GaugeLibraryPage() {
  const { userId, favourites, toggleFavourite } = useMode()
  const { verdict } = useGaugeReading()
  const library = useExerciseLibrary()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ExerciseType | ''>('')
  const [muscle, setMuscle] = useState<(typeof CANONICAL_MUSCLES)[number] | ''>('')
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const all = useMemo(
    () => library.exercises.map(ex => toModeExercise(ex, favourites, userId)),
    [library.exercises, favourites, userId],
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter(ex =>
      (!q || ex.name.toLowerCase().includes(q) || ex.muscleAreas.some(area => area.toLowerCase().includes(q))) &&
      (!type || ex.exerciseType === type) &&
      (!muscle || ex.muscles.includes(muscle)) &&
      (!favouritesOnly || ex.isFavourite),
    )
  }, [all, query, type, muscle, favouritesOnly])
  const shelves = useMemo(() => {
    const grouped: Record<RecoveryTier, ModeExercise[]> = { ready: [], light: [], park: [] }
    for (const exercise of filtered) {
      grouped[recoveryTier(exercise, verdict?.key ?? null)].push(exercise)
    }
    for (const tier of RECOVERY_TIERS) {
      grouped[tier].sort((a, b) => Number(b.isFavourite) - Number(a.isFavourite) || a.name.localeCompare(b.name))
    }
    return RECOVERY_TIERS.map(tier => ({ tier, items: grouped[tier] }))
  }, [filtered, verdict])
  const hasFilters = Boolean(query.trim() || type || muscle || favouritesOnly)
  const clear = () => {
    setQuery('')
    setType('')
    setMuscle('')
    setFavouritesOnly(false)
  }

  return (
    <article className="gg-screen" aria-labelledby="gg-library-title">
      <header className="gg-hero gg-hero--row">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Recovery Shelf · {library.loading && all.length === 0 ? 'loading' : `${filtered.length} of ${all.length} movements`}</p>
          <h1 id="gg-library-title" className="gg-display gg-display--md">Recovery <em>shelf</em></h1>
          <p className="gg-lede">
            The same real library, sorted onto three shelves by what it asks of you today. Low-cost movements
            stay ready; heavy patterns wait until the gauge climbs back.
          </p>
          {verdict ? (
            <p className="gg-shelf-reading">
              Today’s reading: <span className={`gg-dot gg-dot--${verdict.tone}`} aria-hidden="true" />
              <b>{verdict.label} · {verdict.score}/100</b> — {verdict.summary}
            </p>
          ) : (
            <p className="gg-shelf-reading">
              No check-in today, so everything is shown as <b>Ready now</b>.
              <Link to={modePath('gauge', 'today')} className="gg-textlink"> Take the reading →</Link>
            </p>
          )}
        </div>
        <div className="gg-shelf-count" aria-hidden="true">
          <b>{pad2(all.length)}</b>
          <span>movements filed</span>
        </div>
      </header>

      <div className="gg-toolbar">
        <label className="gg-search">
          <span className="gg-sr-only">Search movements</span>
          <span className="gg-search__icon" aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search by name or muscle…"
          />
        </label>
        <label className="gg-select">
          <span>Type</span>
          <select value={type} onChange={event => setType(event.target.value as ExerciseType | '')}>
            <option value="">All types</option>
            {EXERCISE_TYPES.map(value => <option key={value} value={value}>{EXERCISE_TYPE_LABELS[value].label}</option>)}
          </select>
        </label>
        <label className="gg-select">
          <span>Muscle</span>
          <select value={muscle} onChange={event => setMuscle(event.target.value as typeof muscle)}>
            <option value="">All muscles</option>
            {CANONICAL_MUSCLES.map(value => <option key={value} value={value}>{muscleName(value)}</option>)}
          </select>
        </label>
        <div className="gg-toolbar__chips" role="group" aria-label="Filter movements">
          <button
            type="button"
            className={cx('gg-chip', favouritesOnly && 'is-on')}
            aria-pressed={favouritesOnly}
            onClick={() => setFavouritesOnly(value => !value)}
          >★ Favourites</button>
          {hasFilters ? <button type="button" className="gg-chip gg-chip--clear" onClick={clear}>Clear filters</button> : null}
        </div>
      </div>

      {library.error && all.length === 0 ? (
        <div className="gg-state gg-state--error" role="alert">
          <p>{library.error}</p>
          <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void library.refetch()}>Try again</button>
        </div>
      ) : library.loading && all.length === 0 ? (
        <p className="gg-state" role="status">Filing the shelf…</p>
      ) : filtered.length === 0 ? (
        <div className="gg-state gg-state--empty">
          <span className="gg-state__mark" aria-hidden="true">◌</span>
          <p><b>No movements match.</b> Try another search or reset the filters.</p>
          {hasFilters ? <button type="button" className="gg-btn gg-btn--quiet" onClick={clear}>Clear filters</button> : null}
        </div>
      ) : (
        <div className="gg-shelves">
          {shelves.filter(shelf => shelf.items.length > 0).map(({ tier, items }, shelfIndex) => (
            <section key={tier} className={`gg-shelf gg-shelf--${tier}`} aria-labelledby={`gg-shelf-${tier}`}>
              <header className="gg-shelf__head">
                <div className="gg-shelf__title">
                  <span className="gg-shelf__no" aria-hidden="true">{pad2(shelfIndex + 1)}</span>
                  <div>
                    <p className="gg-kicker">Shelf {shelfIndex + 1} · {items.length} {items.length === 1 ? 'movement' : 'movements'}</p>
                    <h2 id={`gg-shelf-${tier}`} className="gg-h2">{RECOVERY_TIER_LABELS[tier]}</h2>
                  </div>
                </div>
                <p className="gg-shelf__desc">{SHELF_DESCRIPTIONS[tier]}</p>
              </header>
              <ul className="gg-shelf-grid">
                {items.map(exercise => {
                  const primary = exercise.muscles[0]
                  const demand = exerciseDemand(exercise)
                  return (
                    <li key={exercise.id} className={cx('gg-shelf-card', exercise.isFavourite && 'is-fav')}>
                      <button type="button" className="gg-shelf-card__main" onClick={() => setDetail(exercise)}>
                        <span className="gg-shelf-card__art">
                          <ShelfGlyph tier={tier} demand={demand} />
                          <span className="gg-shelf-card__no" aria-hidden="true">No. {pad2((exercise.id % 89) + 1)}</span>
                        </span>
                        <span className="gg-shelf-card__body">
                          <b>{exercise.name}</b>
                          <small>{exercise.typeLabel}{primary ? ` · ${muscleName(primary)}` : ''}</small>
                          <span className="gg-shelf-card__meta">
                            <span className="gg-shelf-card__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                            <span className="gg-shelf-card__demand">{demand} demand</span>
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={cx('gg-star', exercise.isFavourite && 'is-on')}
                        aria-pressed={exercise.isFavourite}
                        aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                        onClick={() => toggleFavourite(exercise.id)}
                      >★</button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

