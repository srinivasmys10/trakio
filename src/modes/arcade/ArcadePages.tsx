import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useMode } from '../ModeContext'
import {
  logLine, useLibraryBrowser, useRunPlan, useWeekPlan, type ModeExercise, type RunPlan,
} from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel } from '../ui'
import { muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, cx, fmt, pad2, plural, weekdayLong } from '../format'
import {
  ArrowRightIcon, CalendarIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, FootprintsIcon,
  HammerIcon, RetryIcon, SearchIcon, StarIcon, SwordsIcon, TrashIcon, TrophyIcon,
} from '../icons'
import { BossSprite, QuestRow, ArcadeFace } from './parts'
import { useArcade } from './context'

function Winbar({ label, tone, id }: { label: string; tone?: 'pink' | 'cyan'; id?: string }) {
  return (
    <div className={cx('aq-winbar', tone && `aq-winbar--${tone}`)}>
      <span id={id}>{label}</span>
      <span className="aq-winbar__dots" aria-hidden="true"><i /><i /><i /></span>
    </div>
  )
}

function rewardFor(session: ModeRunSession): number {
  return 80 + (session.isLong ? 40 : 0) + (session.isRace ? 500 : 0)
}

/** The fight card for one marathon session (today's boss, the week boss or the final boss). */
function BossCard({ runs, session, onFight, label }: { runs: RunPlan; session: ModeRunSession; onFight: () => void; label: string }) {
  const done = runs.isDone(session.date)
  return (
    <>
      <div className={cx('aq-boss__arena', done && 'is-defeated')}>
        {done ? <span className="aq-boss__stamp">DEFEATED</span> : null}
        <div className="aq-boss__sprite"><BossSprite /></div>
      </div>
      <div className="aq-boss__name">
        <h2>{session.title}</h2>
        <span>{label}</span>
      </div>
      <p className="aq-boss__desc">{session.description}{sessionTargets(session) ? ` · ${sessionTargets(session)}` : ''}</p>
      <div className="aq-boss__hp" role="img" aria-label={done ? 'Boss defeated' : 'Boss health 10 of 10'}>
        {Array.from({ length: 10 }, (_, index) => <i key={index} className={!done ? 'is-on' : undefined} />)}
      </div>
      <div className="aq-boss__hplabel">
        <span>HP {done ? 0 : 10} / 10</span>
        <b>{done ? `VICTORY +${rewardFor(session)} XP` : `REWARD +${rewardFor(session)} XP`}</b>
      </div>
      {done ? <p className="aq-boss__result">Logged · {logLine(runs, session.date)}</p> : null}
      <button type="button" className={cx('aq-btn aq-btn--full', done ? 'aq-btn--lime' : 'aq-btn--pink')} onClick={onFight}>
        <SwordsIcon /> {done ? 'Edit run log' : 'Fight the boss'}
      </button>
    </>
  )
}

// ─── Today ──────────────────────────────────────────────────────────────────

export function ArcadeTodayPage() {
  const { today, displayName } = useMode()
  const { summary, openPlayer } = useArcade()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)

  const slots = plan.dayFor(today).slots
  const doneCount = slots.filter(slot => slot.done).length
  const remaining = slots.length - doneCount
  const level = summary?.level
  const boss = runs.todays
  const earned = summary?.badges.filter(badge => badge.earned) ?? []

  return (
    <div className="aq-screen">
      <div className="aq-quest-grid">
        <div className="aq-col">
          <section className="aq-panel" aria-labelledby="aq-daily-title">
            <Winbar label={`QUEST LOG // ${fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}`} />
            <div className="aq-daily__head">
              <div>
                <p className="aq-kicker aq-kicker--yellow">Player one · {displayName}</p>
                <h1 id="aq-daily-title">Daily <span>Quests</span></h1>
                <p>
                  {plan.week.isPending
                    ? 'Loading your real training day…'
                    : slots.length === 0
                      ? `${displayName}, today is a rest stage. Recover well, or build a session if you are feeling heroic.`
                      : remaining === 0
                        ? `Every quest cleared, ${displayName}. The stage is yours.`
                        : `${displayName}, ${plural(remaining, 'real exercise stands', 'real exercises stand')} between you and a cleared stage.`}
                </p>
              </div>
              <div className="aq-xp-badge" aria-label={`Level ${level?.level ?? 1}, total XP ${summary?.xp ?? 0}`}>
                <b>{summary ? summary.xp.toLocaleString() : '—'}</b>
                <small>TOTAL XP</small>
              </div>
            </div>
            <div className="aq-xp-row">
              <div className="aq-xp-bar" role="progressbar" aria-label={level ? `Level ${level.level} experience` : 'Level experience'} aria-valuemin={0} aria-valuemax={level?.xpForNext ?? 150} aria-valuenow={level?.xpIntoLevel ?? 0}>
                <i style={{ width: `${Math.max(2, level?.pct ?? 0)}%` }} />
              </div>
              <span className="aq-xp-row__meta">{level ? `LV ${level.level} · ${level.xpIntoLevel} / ${level.xpForNext} XP` : 'LV — · LOADING XP'}</span>
            </div>

            {plan.week.isPending ? (
              <div className="aq-pending" aria-live="polite"><span /><span /><span /></div>
            ) : plan.week.isError ? (
              <div className="aq-empty">
                <b>Quest log unavailable</b>
                <span>{plan.week.error}</span>
                <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void plan.week.refetch()}><RetryIcon /> Try again</button>
              </div>
            ) : slots.length === 0 ? (
              <div className="aq-empty" data-testid="arcade-rest-day">
                <b>Rest stage — no quests today</b>
                <span>Rest is part of the campaign. Build a real session for today if you want to train.</span>
                <div className="aq-empty__actions">
                  <button type="button" className="aq-btn aq-btn--sm" onClick={() => setBuilder(today)}><SwordsIcon /> Build today’s session</button>
                  <Link to="/arcade/campaign" className="aq-btn aq-btn--ghost aq-btn--sm">Open campaign <ArrowRightIcon /></Link>
                </div>
              </div>
            ) : (
              <ol className="aq-objectives">
                {slots.map((slot, index) => (
                  <QuestRow
                    key={slot.id}
                    slot={slot}
                    index={index}
                    busy={plan.isBusy(slot.id)}
                    onToggle={() => plan.toggle(slot)}
                    onOpen={() => setDetail(slot.exercise)}
                    onRemove={() => void plan.remove(slot)}
                  />
                ))}
              </ol>
            )}
            {slots.length > 0 ? (
              <div className="aq-daily__foot">
                <span>{doneCount} / {slots.length} cleared</span>
                <div className="aq-daily__foot-actions">
                  <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => setBuilder(today)}>Add exercises</button>
                  <Link to="/arcade/campaign" className="aq-btn aq-btn--ghost aq-btn--sm"><CalendarIcon /> Campaign</Link>
                </div>
              </div>
            ) : null}
          </section>

          <section className={cx('aq-panel aq-boss', boss && runs.isDone(boss.date) && 'is-defeated')} aria-labelledby="aq-boss-title">
            <Winbar label="BOSS RUN // TODAY" tone="pink" id="aq-boss-title" />
            <div className="aq-boss__body">
              {runs.loading ? (
                <p className="aq-muted-note">Checking today’s run…</p>
              ) : runs.error ? (
                <div className="aq-empty">
                  <b>Running plan unavailable</b>
                  <span>{runs.error}</span>
                  <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void runs.refetch()}><RetryIcon /> Try again</button>
                </div>
              ) : !runs.active ? (
                <div className="aq-empty">
                  <b>No raid in progress</b>
                  <span>Start a prebuilt plan to face a boss run each day, or log any run for +80 XP.</span>
                  <Link to="/arcade/runs" className="aq-btn aq-btn--ghost aq-btn--sm">Open runs <ArrowRightIcon /></Link>
                </div>
              ) : boss ? (
                <BossCard runs={runs} session={boss} label={`${boss.phase} · WK ${boss.weekNum}`} onFight={() => setLogSession(boss)} />
              ) : (
                <div className="aq-empty">
                  <b>{runs.upcoming ? 'No boss today — next up' : 'Every boss cleared'}</b>
                  {runs.upcoming ? (
                    <span>{runs.upcoming.title} · WK {runs.upcoming.weekNum} · {fmt(runs.upcoming.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                  ) : (
                    <span>Every session of {runs.planName} is logged. Legendary.</span>
                  )}
                  <Link to="/arcade/runs" className="aq-btn aq-btn--ghost aq-btn--sm">Open runs <ArrowRightIcon /></Link>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="aq-col aq-col--side">
          <section className="aq-panel" aria-labelledby="aq-hero-title">
            <Winbar label="PLAYER ONE" />
            <div className="aq-hero aq-hero--panel">
              <span className="aq-avatar aq-avatar--lg"><ArcadeFace /></span>
              <div className="aq-hero__id">
                <h2 id="aq-hero-title">{displayName}</h2>
                <p>Lv {level?.level ?? '—'} · {level?.title ?? 'Loading'}</p>
              </div>
              <span className="aq-hero__class">{summary?.streak.current ?? 0}D STREAK</span>
              <div className="aq-stats" aria-label="Real training totals">
                {([
                  ['Exercises', summary?.totals.exercises ?? 0, 100],
                  ['Full days', summary?.totals.days ?? 0, 30],
                  ['Runs', summary?.totals.runs ?? 0, 120],
                ] as const).map(([label, value, scale]) => (
                  <div key={label} className="aq-stat-row">
                    <span>{label}</span>
                    <div className="aq-stat-bar"><i style={{ width: `${Math.min(100, (value / scale) * 100)}%` }} /></div>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <div className="aq-hero__badges">
                {earned.slice(0, 4).map(badge => (
                  <span key={badge.id} className={cx('aq-medal', `aq-medal--${badge.tone}`)} title={badge.description}>{badge.label.slice(0, 2).toUpperCase()}</span>
                ))}
                <span>{summary ? `${earned.length} of ${summary.badges.length} badges earned` : 'Loading badges…'}</span>
              </div>
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--full aq-hero__btn" onClick={openPlayer}>Open player card</button>
            </div>
          </section>

          <section className="aq-panel" aria-labelledby="aq-week-mini-title">
            <Winbar label="THIS WEEK // REAL PLANNER" tone="cyan" />
            <div className="aq-week-mini">
              <h2 id="aq-week-mini-title" className="aq-sr-only">This week</h2>
              <div className="aq-week-mini__grid">
                {plan.days.map((day, index) => (
                  <Link key={day.date} to="/arcade/campaign" className={cx('aq-mini-day', day.date === today && 'is-today', day.complete && 'is-done')}>
                    <span>{DOW_SHORT[index]}</span>
                    <b>{Number(day.date.slice(8, 10))}</b>
                    <i aria-hidden="true">{day.complete ? '★' : day.slots.length === 0 ? '·' : `${day.slots.length}`}</i>
                    <span className="aq-sr-only"> {weekdayLong(day.date)}: {day.slots.length === 0 ? 'rest day' : day.complete ? 'complete' : plural(day.slots.length, 'exercise')}</span>
                  </Link>
                ))}
              </div>
              <Link to="/arcade/campaign" className="aq-btn aq-btn--ghost aq-btn--full aq-btn--sm">Open campaign map <ArrowRightIcon /></Link>
            </div>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Boss run" onClose={() => setLogSession(null)} />
    </div>
  )
}

// ─── Campaign (week) ────────────────────────────────────────────────────────

export function ArcadeCampaignPage() {
  const { today } = useMode()
  const plan = useWeekPlan(today)
  const [selectedDate, setSelectedDate] = useState(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.dayFor(selectedDate)
  const total = day.slots.length
  const doneEx = day.slots.filter(slot => slot.done).length
  const complete = total > 0 && doneEx === total
  const weekdayIndex = Math.max(0, plan.days.findIndex(item => item.date === day.date))
  const clearedDays = plan.days.filter(item => item.complete).length
  const totalMoves = plan.days.reduce((sum, item) => sum + item.slots.length, 0)
  const longDay = fmt(day.date, { weekday: 'long', month: 'short', day: 'numeric' })
  const heading = total === 1 ? day.slots[0].exercise.name : total > 1 ? `${day.slots[0].exercise.name} + ${total - 1} more` : complete ? 'Cleared stage' : 'Rest Day'

  return (
    <div className="aq-screen" aria-labelledby="aq-week-title">
      <header className="aq-page-head">
        <div>
          <span className="aq-kicker">Campaign // Week of {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</span>
          <h1 id="aq-week-title">The <span>Iron Road</span></h1>
          <p>Seven stages, one real training week. Pick a day on the map to inspect its quests, tick off exercises, or load a fresh session from your library.</p>
          <button type="button" className="aq-btn aq-btn--sm" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
        <div className="aq-head-stats">
          <div className="aq-head-stat"><b>{pad2(clearedDays)}/7</b><small>Stages cleared</small></div>
          <div className="aq-head-stat aq-head-stat--cyan"><b>{totalMoves}</b><small>Total moves</small></div>
        </div>
      </header>

      <section className="aq-panel aq-week-map" aria-label="Choose a day">
        <Winbar label="Campaign Map // Choose Your Stage" />
        <div className="aq-map-scroll">
          <div className="aq-map-track" role="group" aria-label="Week campaign map">
            {plan.days.map((item, index) => {
              const isSelected = item.date === day.date
              return (
                <button
                  key={item.date}
                  type="button"
                  aria-pressed={isSelected}
                  className={cx('aq-node', item.complete && 'is-done', item.date === today && 'is-today', isSelected && 'is-selected')}
                  onClick={() => setSelectedDate(item.date)}
                >
                  <span className="aq-node__orb">{item.complete && !isSelected ? '✓' : Number(item.date.slice(8, 10))}</span>
                  <span className="aq-node__day">{DOW_SHORT[index].toUpperCase()} · {Number(item.date.slice(8, 10))}</span>
                  <span className="aq-node__title">{item.slots[0]?.exercise.name ?? (item.complete ? 'Rest stage' : 'Open stage')}</span>
                  <span className="aq-node__state">
                    {isSelected ? 'Selected' : item.complete ? 'Cleared' : item.date === today ? 'In progress' : item.slots.length > 0 ? `${item.slots.length} quests` : 'Rest'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      <div className="aq-week-body">
        <section className="aq-panel aq-stage" aria-labelledby="aq-stage-title">
          <Winbar label={`Stage ${pad2(weekdayIndex + 1)} // ${longDay}`} />
          {plan.week.isPending ? (
            <div className="aq-empty"><b>Loading this week’s real quests…</b></div>
          ) : plan.week.isError ? (
            <div className="aq-empty">
              <b>Campaign map unavailable</b>
              <span>{plan.week.error}</span>
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void plan.week.refetch()}><RetryIcon /> Try again</button>
            </div>
          ) : (
            <>
              <div className="aq-stage__head">
                <div>
                  <span className={cx('aq-kicker', complete ? 'aq-kicker--lime' : 'aq-kicker--yellow')}>
                    {complete ? 'Stage cleared' : total === 0 ? 'Rest stage' : 'Stage in progress'}{day.date === today ? ' · Today' : ''}
                  </span>
                  <h2 id="aq-stage-title">{heading}</h2>
                  <p>{total === 0 ? 'No quests loaded on this stage. Rest is part of the campaign — or build a session.' : 'Clear every objective to bank the stage. Tap an exercise name to open its codex entry.'}</p>
                </div>
                <div className="aq-stage__count" aria-live="polite">{pad2(doneEx)}<small>/{pad2(total)}</small></div>
              </div>
              {total === 0 ? (
                <div className="aq-empty-stage"><b>Rest stage. Nothing to clear.</b><span>Use the training camp to load a session, or enjoy the recovery.</span></div>
              ) : (
                <ol className="aq-objectives">
                  {day.slots.map((slot, index) => (
                    <QuestRow
                      key={slot.id}
                      slot={slot}
                      index={index}
                      busy={plan.isBusy(slot.id)}
                      onToggle={() => plan.toggle(slot)}
                      onOpen={() => setDetail(slot.exercise)}
                      onRemove={() => void plan.remove(slot)}
                    />
                  ))}
                </ol>
              )}
              <div className="aq-stage__foot">
                <span className="aq-stage__note">{total === 0 ? 'Rest stages count toward the campaign' : complete ? 'All objectives logged — stage cleared' : `${total - doneEx} of ${total} quests still open`}</span>
                {total > 0 ? (
                  <>
                    <button type="button" className={cx('aq-btn aq-btn--sm', complete ? 'aq-btn--ghost' : 'aq-btn--lime')} onClick={() => plan.setComplete(day.date, !complete)} disabled={plan.completing}>
                      {complete ? 'Reopen stage' : 'Clear stage'} <CheckIcon />
                    </button>
                    <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void plan.wipe(day.date)} disabled={plan.clearing}><TrashIcon /> Wipe stage</button>
                  </>
                ) : null}
                <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => setBuilder(day.date)}><HammerIcon /> Build stage</button>
              </div>
            </>
          )}
        </section>

        <aside className="aq-panel aq-camp" aria-labelledby="aq-camp-title">
          <Winbar label="Training Camp // Real Library" />
          <div className="aq-camp__body">
            <h2 id="aq-camp-title" className="aq-sr-only">Training camp</h2>
            <p>Load {longDay} with a real session from your exercise library. Auto-build picks a balanced workout for a focus, or hand-pick every move.</p>
            <button type="button" className="aq-btn aq-btn--cyan aq-btn--full" onClick={() => setBuilder(day.date)}><HammerIcon /> Build {DOW_SHORT[weekdayIndex]}</button>
            <p className="aq-camp__hint">Fresh quests start unticked. Use the bin next to a quest to remove it, or Wipe stage to start the day over. Both can be undone straight away, and XP already banked always stays.</p>
          </div>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />

      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

// ─── Codex (library) ────────────────────────────────────────────────────────

const RARITY: Record<ExerciseType, string> = {
  upper_body: 'Core', lower_body: 'Core', full_body: 'Epic', core: 'Common', cardio: 'Uncommon', flexibility: 'Rare', other: 'Mystery',
}
const RARITY_CLASS: Record<ExerciseType, string> = {
  upper_body: 'aq-rar-strength', lower_body: 'aq-rar-strength', full_body: 'aq-rar-other', core: 'aq-rar-bodyweight',
  cardio: 'aq-rar-cardio', flexibility: 'aq-rar-mobility', other: 'aq-rar-other',
}

export function ArcadeCodexPage() {
  const library = useLibraryBrowser(24)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const favCount = library.all.filter(exercise => exercise.isFavourite).length

  return (
    <div className="aq-screen" aria-labelledby="aq-codex-title">
      <header className="aq-page-head">
        <div>
          <span className="aq-kicker">Move Codex // Your real exercise library</span>
          <h1 id="aq-codex-title">Move <span>Codex</span></h1>
          <p>Every movement you’ve unlocked, filed like a collectible card. Open one for its how-to and muscle map, or star the keepers.</p>
        </div>
        <div className="aq-head-stats">
          <div className="aq-head-stat"><b>{library.total}</b><small>{library.filtered ? 'Matches' : 'Moves found'}</small></div>
          <div className="aq-head-stat aq-head-stat--lime"><b>{favCount}</b><small>Favourites</small></div>
        </div>
      </header>

      <div className="aq-codex-toolbar">
        <label className="aq-search-box">
          <span className="aq-sr-only">Search the move codex</span>
          <SearchIcon />
          <input type="search" placeholder="Search moves or muscles…" value={library.query} onChange={event => library.setQuery(event.target.value)} autoComplete="off" />
        </label>
        <div className="aq-filters" role="group" aria-label="Filter by exercise type">
          <button type="button" className={cx('aq-filter-btn', library.type === '' && 'is-active')} aria-pressed={library.type === ''} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map(value => (
            <button key={value} type="button" className={cx('aq-filter-btn', library.type === value && 'is-active')} aria-pressed={library.type === value} onClick={() => library.setType(value)}>
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button type="button" className={cx('aq-filter-btn', library.favouritesOnly && 'is-active')} aria-pressed={library.favouritesOnly} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>★ Favs</button>
        </div>
      </div>

      <div className="aq-codex-meta" aria-live="polite">
        <span>{library.list.isPending ? 'Opening the codex…' : library.total === 0 ? 'No moves match' : `Showing ${pad2(library.rangeStart)}–${pad2(library.rangeEnd)} of ${plural(library.total, 'move')}`}</span>
        <span>{favCount} favourited</span>
        <span>Tap a card to inspect</span>
      </div>

      {library.list.isPending ? (
        <div className="aq-codex-empty"><b>Loading moves…</b></div>
      ) : library.list.isError ? (
        <div className="aq-codex-empty">
          <b>Codex unavailable</b>
          <span>{library.list.error}</span>
          <button type="button" className="aq-btn aq-btn--sm" onClick={() => void library.list.refetch()}><RetryIcon /> Try again</button>
        </div>
      ) : library.items.length === 0 ? (
        <div className="aq-codex-empty">
          <b>No moves in this chest.</b>
          <span>Try a different word or clear the filter.</span>
          <button type="button" className="aq-btn aq-btn--sm" onClick={library.clear}>Reset codex</button>
        </div>
      ) : (
        <div className="aq-ability-grid">
          {library.items.map((exercise, index) => (
            <article key={exercise.id} className={cx('aq-ability', RARITY_CLASS[exercise.exerciseType])}>
              <button type="button" className="aq-ability__hit" onClick={() => setDetail(exercise)}>
                <span className="aq-ability__top">
                  <span>#{pad2(library.rangeStart + index)} · {exercise.typeLabel}</span>
                  <span>{RARITY[exercise.exerciseType]}</span>
                </span>
                <span className="aq-ability__name">{exercise.name}</span>
                <span className="aq-ability__muscles">{exercise.muscleAreas.slice(0, 3).map(muscleName).join(' · ') || 'Untagged'}</span>
                <span className="aq-sr-only">Open move card</span>
              </button>
              <div className="aq-ability__foot">
                <span className="aq-pill">{exercise.defaultSets} × {exercise.defaultReps}</span>
                <span className="aq-ability__open">Open ↗</span>
                <button
                  type="button"
                  className={cx('aq-fav', exercise.isFavourite && 'is-fav')}
                  aria-pressed={exercise.isFavourite}
                  aria-label={`${exercise.isFavourite ? 'Remove from' : 'Add to'} favourites: ${exercise.name}`}
                  onClick={() => library.favourite(exercise)}
                >
                  <StarIcon filled={exercise.isFavourite} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {library.totalPages > 1 ? (
        <div className="aq-pager" role="group" aria-label="Codex pages">
          <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}><ChevronLeftIcon /> Prev</button>
          <span className="aq-pager__label">Page {library.page} / {library.totalPages}</span>
          <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next <ChevronRightIcon /></button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

// ─── Runs (marathon raid) ───────────────────────────────────────────────────

function ArcadeRaid({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const total = runs.totalWeeks
  const week = runs.weekInfo(weekNum)
  const sessions = runs.sessionsForWeek(weekNum)
  const weekBoss = sessions.find(session => session.isRace) ?? sessions.find(session => session.isLong)
    ?? [...sessions].filter(session => !session.isRest).sort((a, b) => (b.km ?? 0) - (a.km ?? 0))[0] ?? null
  const finalBoss = runs.raceDate ? (runs.sessions.find(session => session.isRace) ?? null) : null
  const weekDone = sessions.filter(session => !session.isRest && runs.isDone(session.date)).length
  const weekTotal = sessions.filter(session => !session.isRest).length

  return (
    <div className="aq-screen" aria-labelledby="aq-run-title">
      <header className="aq-page-head">
        <div>
          <span className="aq-kicker">Endurance Trials // Week {pad2(runs.currentWeek)} of {pad2(total)}</span>
          <h1 id="aq-run-title">Endurance <span className="aq-pink">Trials</span></h1>
          <p>Your running plan as a raid. Every session logged banks +80 XP, long runs +40 more, each cleared phase +150 and race day +500. Runs logged without a plan earn +80 too.</p>
        </div>
        <div className="aq-head-stats">
          <div className="aq-head-stat"><b>{runs.done}/{runs.total}</b><small>Trials banked</small></div>
          {runs.daysToRace !== null
            ? <div className="aq-head-stat aq-head-stat--cyan"><b>{(runs.daysToRace ?? 0) > 0 ? `T−${runs.daysToRace ?? 0}` : 'RACE'}</b><small>Days to race</small></div>
            : <div className="aq-head-stat aq-head-stat--cyan"><b>{runs.pct}%</b><small>Raid progress</small></div>}
        </div>
      </header>

      {runs.error ? (
        <div className="aq-empty">
          <b>Running plan unavailable</b>
          <span>{runs.error}</span>
          <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void runs.refetch()}><RetryIcon /> Try again</button>
        </div>
      ) : null}

      <div className="aq-run-layout">
        <div className="aq-col">
          <section className="aq-panel aq-raid" aria-labelledby="aq-raid-title">
            <Winbar label="Active Raid // Run Club" />
            <div className="aq-raid__body">
              <div className="aq-raid__top">
                <div>
                  <span className="aq-kicker aq-kicker--yellow">{week ? `${week.phase} · phase ${week.phaseNum}` : 'Running'}</span>
                  <h2 id="aq-raid-title"><span>{runs.planName.split(' ')[0]}</span> {runs.planName.split(' ').slice(1).join(' ')}</h2>
                  <p>{week ? `${week.focus} · ${week.weeklyKm} km this week.` : (runs.template?.description ?? '')}</p>
                </div>
                <div className="aq-raid__week"><b>{pad2(weekNum)}</b><small>/ {pad2(total)} weeks</small></div>
              </div>
              <div className="aq-raid__progress">
                <div className="aq-raid__labels"><span>{runs.done} of {runs.total} sessions banked</span><span>{runs.pct}%</span></div>
                <div className="aq-raid__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={runs.currentWeek} aria-label="Raid progress by week">
                  {(runs.plan?.weeks ?? []).map(item => {
                    const weekSessions = runs.sessionsForWeek(item.weekNum).filter(session => !session.isRest)
                    const cleared = weekSessions.length > 0 && weekSessions.every(session => runs.isDone(session.date))
                    return <i key={item.weekNum} className={cleared ? 'is-on' : undefined} />
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="aq-panel aq-trials" aria-labelledby="aq-trials-title">
            <Winbar label={`Week ${pad2(weekNum)} // Trial Schedule · ${weekDone}/${weekTotal}`} id="aq-trials-title" />
            <div className="aq-pager" role="group" aria-label="Choose raid week">
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => setWeekNum(n => Math.max(1, n - 1))} disabled={weekNum <= 1}><ChevronLeftIcon /> Prev</button>
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => setWeekNum(runs.currentWeek)} disabled={weekNum === runs.currentWeek}>This week</button>
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => setWeekNum(n => Math.min(total, n + 1))} disabled={weekNum >= total}>Next <ChevronRightIcon /></button>
            </div>
            <div>
              {sessions.map(session => {
                const done = runs.isDone(session.date)
                return (
                  <div key={session.date} className={cx('aq-trial', done && 'is-done', session.isRest && 'aq-trial--rest')}>
                    <div className="aq-trial__day">
                      <b>{DOW_SHORT[session.dayOfWeek - 1].toUpperCase()}</b>
                      <small>{Number(session.date.slice(8, 10))}</small>
                    </div>
                    <button type="button" className="aq-trial__info" onClick={() => { if (!session.isRest) setLogSession(session) }} disabled={session.isRest}>
                      <b>{session.title}</b>
                      <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest day · recover well' : sessionTargets(session)}</small>
                    </button>
                    <span className="aq-pill">{session.typeLabel}</span>
                    <span className="aq-trial__km">{session.isRest ? 'REST' : session.km ? `${session.km} KM` : session.duration ?? 'RUN'}</span>
                    {session.isRest ? (
                      <span className="aq-trial__tick aq-sr-only">Rest</span>
                    ) : (
                      <button type="button" className="aq-trial__tick" onClick={() => setLogSession(session)} aria-pressed={done} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}>
                        {done ? <CheckIcon /> : <SwordsIcon />}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </div>

        <aside className="aq-run-side">
          <section className="aq-panel" aria-labelledby="aq-boss-event-title">
            <Winbar label={`Week Boss // ${weekBoss ? weekBoss.title : 'Rest week'}`} tone="pink" id="aq-boss-event-title" />
            <div className="aq-boss__body">
              {weekBoss ? (
                <BossCard runs={runs} session={weekBoss} label={weekBoss.km ? `${weekBoss.km} KM` : weekBoss.typeLabel} onFight={() => setLogSession(weekBoss)} />
              ) : (
                <div className="aq-empty"><b>No boss this week</b><span>Every session in week {weekNum} is a rest day. Recover well.</span></div>
              )}
            </div>
          </section>

          {finalBoss ? (
            <section className="aq-panel" aria-labelledby="aq-final-title">
              <Winbar label="Final Boss // Race Day" tone="cyan" id="aq-final-title" />
              <div className="aq-side-body">
                <p>
                  <b>{finalBoss.title}</b> · {fmt(finalBoss.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.{' '}
                  {runs.isDone(finalBoss.date) ? 'Conquered. +500 XP banked.' : (runs.daysToRace ?? 0) > 0 ? `${plural(runs.daysToRace ?? 0, 'day')} to go. Its HP drops as you bank the plan: ${100 - runs.pct}% left.` : 'Log it to claim +500 XP.'}
                </p>
                <div className="aq-boss__hp" role="img" aria-label={`Final boss health ${100 - runs.pct} percent`}>
                  {Array.from({ length: 10 }, (_, index) => <i key={index} className={index < Math.ceil((100 - runs.pct) / 10) ? 'is-on' : undefined} />)}
                </div>
                <button type="button" className="aq-btn aq-btn--cyan aq-btn--full aq-mt-12" onClick={() => setLogSession(finalBoss)}>
                  <FootprintsIcon /> {runs.isDone(finalBoss.date) ? 'Edit race log' : 'Log race day'}
                </button>
              </div>
            </section>
          ) : null}

          <section className="aq-panel" aria-labelledby="aq-chapters-title">
            <Winbar label="Chapters // Plan phases" id="aq-chapters-title" />
            <div className="aq-side-body">
              <div className="aq-plan-list">
                {runs.phases.map(phase => (
                  <div key={phase.num} className={cx('aq-plan-row', phase.complete && 'is-active')}>
                    <div>
                      <div className="aq-plan-row__name">{phase.num}. {phase.name}</div>
                      <div className="aq-plan-row__meta">Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total} trials</div>
                    </div>
                    <span className={cx('aq-pill', phase.complete && 'is-on')}>{phase.complete ? '+150 ✓' : `${phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%`}</span>
                  </div>
                ))}
              </div>
              <p className="aq-camp__hint aq-mt-12"><TrophyIcon /> Removing a run log keeps any XP already earned.</p>
            </div>
          </section>
        </aside>
      </div>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Boss run" onClose={() => setLogSession(null)} />
    </div>
  )
}

export function ArcadeRunsPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <>
      {runs.active ? <ArcadeRaid runs={runs} /> : (
        <div className="aq-screen" aria-labelledby="aq-run-title">
          <header className="aq-page-head">
            <div>
              <span className="aq-kicker">Endurance Trials // {runs.loading ? 'Loading' : 'No active raid'}</span>
              <h1 id="aq-run-title">Endurance <span className="aq-pink">Trials</span></h1>
              <p>Pick a prebuilt plan below to start a raid with daily boss runs, phase rewards and a race-day final boss. Any run you log earns +80 XP.</p>
            </div>
            <div className="aq-head-stats">
              <div className="aq-head-stat"><b>{runs.history.length}</b><small>Runs logged</small></div>
            </div>
          </header>
          {runs.error ? (
            <div className="aq-empty">
              <b>Running unavailable</b>
              <span>{runs.error}</span>
              <button type="button" className="aq-btn aq-btn--ghost aq-btn--sm" onClick={() => void runs.refetch()}><RetryIcon /> Try again</button>
            </div>
          ) : null}
        </div>
      )}
      <RunningPanel runs={runs} />
    </>
  )
}
