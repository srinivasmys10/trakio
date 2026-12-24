import { useState, type ReactNode } from 'react'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useMode } from '../ModeContext'
import {
  useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan, type DayNode, type ModeExercise, type RunPlan, type WeekPlan, logLine,
} from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel } from '../ui'
import { muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, dayOfYear, fmt, pad2, plural, stamp, weekStartOf } from '../format'

const TYPE_CODE: Record<ExerciseType, string> = {
  upper_body: 'UB', lower_body: 'LB', core: 'CR', cardio: 'CV', full_body: 'FB', flexibility: 'FX', other: 'OT',
}

function TitleBlock({ title, number, date, extra }: { title: string; number: string; date: string; extra: Array<[string, string]> }) {
  return (
    <dl className="bp-titleblock">
      <div className="bp-titleblock__title"><dt>Drawing</dt><dd>{title}</dd></div>
      <div><dt>Dwg no.</dt><dd>{number}</dd></div>
      <div><dt>Date</dt><dd>{stamp(date)}</dd></div>
      {extra.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}

function Sheet({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <article className="bp-sheet" aria-labelledby={labelledBy}>
      <span className="bp-corner bp-corner--tl" aria-hidden="true" />
      <span className="bp-corner bp-corner--tr" aria-hidden="true" />
      <span className="bp-corner bp-corner--bl" aria-hidden="true" />
      <span className="bp-corner bp-corner--br" aria-hidden="true" />
      {children}
    </article>
  )
}

function PartsList({ day, plan, onOpen }: { day: DayNode; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void }) {
  if (plan.week.isError) return <p className="bp-note" role="alert">{plan.week.error}</p>
  if (day.slots.length === 0) {
    return <p className="bp-note">{plan.week.isPending ? 'Loading parts list…' : 'No parts on this sheet. Rest day: nothing to assemble.'}</p>
  }
  return (
    <div className="bp-table-wrap">
      <table className="bp-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Part</th>
            <th scope="col">Qty</th>
            <th scope="col">Code</th>
            <th scope="col" className="bp-hide-sm">Acts on</th>
            <th scope="col">Status</th>
            <th scope="col"><span className="md-sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {day.slots.map((slot, index) => {
            const busy = plan.isBusy(slot.id)
            return (
              <tr key={slot.id} className={cx(slot.done && 'is-done')}>
                <td className="bp-num">{pad2(index + 1)}</td>
                <td><button type="button" className="bp-part" onClick={() => onOpen(slot.exercise)}>{slot.exercise.name}</button></td>
                <td className="bp-num">{slot.sets}×{slot.reps}</td>
                <td className="bp-num">{TYPE_CODE[slot.exercise.exerciseType]}</td>
                <td className="bp-hide-sm">{slot.exercise.muscleAreas.slice(0, 2).map(muscleName).join(' / ')}</td>
                <td>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={slot.done}
                    aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
                    className="bp-check"
                    onClick={() => plan.toggle(slot)}
                    disabled={busy}
                  >
                    {slot.done ? 'OK' : '—'}
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="bp-del"
                    onClick={() => void plan.remove(slot)}
                    disabled={busy}
                    aria-label={`Remove ${slot.exercise.name} from this day`}
                    title="Delete part (you can undo)"
                  >
                    DEL
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function SheetActions({ day, plan, onBuild }: { day: DayNode; plan: WeekPlan; onBuild: (date: string) => void }) {
  return (
    <div className="bp-actions">
      <button type="button" className="bp-btn" onClick={() => onBuild(day.date)}>{day.slots.length ? 'Add parts' : 'Draft this day'}</button>
      {day.slots.length > 0 ? (
        <>
          <button type="button" className="bp-btn bp-btn--line" onClick={() => plan.setComplete(day.date, !day.complete)} disabled={plan.completing}>
            {day.complete ? 'Reopen sheet' : 'Sign off sheet'}
          </button>
          <button type="button" className="bp-btn bp-btn--line" onClick={() => void plan.wipe(day.date)} disabled={plan.clearing}>Clear sheet</button>
        </>
      ) : null}
    </div>
  )
}

// ─── Sheet 01: Assembly (today) ─────────────────────────────────────────────

export function BlueprintAssemblyPage() {
  const { today } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.dayFor(today)
  const done = day.slots.filter(slot => slot.done).length
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  return (
    <Sheet labelledBy="bp-assembly-title">
      <header className="bp-sheet__head">
        <div>
          <p className="bp-label">Sheet 01 · Assembly</p>
          <h1 id="bp-assembly-title">Daily assembly</h1>
          <p className="bp-note">{day.slots.length === 0 ? 'No parts scheduled today.' : `${done} of ${plural(day.slots.length, 'part')} fitted.`}</p>
        </div>
        <TitleBlock
          title={fmt(today, { weekday: 'long' })}
          number={`TRK-A-${String(dayOfYear(today)).padStart(3, '0')}`}
          date={today}
          extra={[['Rev', day.complete ? 'B · Signed' : 'A · Open'], ['Streak', `${activity.streak} d`]]}
        />
      </header>
      <section aria-labelledby="bp-parts-title">
        <h2 id="bp-parts-title" className="bp-h2">Parts list</h2>
        <PartsList day={day} plan={plan} onOpen={setDetail} />
        <SheetActions day={day} plan={plan} onBuild={setBuilder} />
      </section>
      <div className="bp-split">
        <section className="bp-callout" aria-labelledby="bp-runspec-title">
          <h2 id="bp-runspec-title" className="bp-h2">Run specification</h2>
          {run ? (
            <>
              <p className="bp-spec"><b>{run.title}</b> — {runDone ? `logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</p>
              <button type="button" className="bp-btn" onClick={() => setLogSession(run)} aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}>
                {runDone ? 'Revise log' : 'Log run'}
              </button>
            </>
          ) : (
            <p className="bp-note">
              {runs.loading ? 'Loading route…' : !runs.active ? 'No route on file. Start a plan or log any run on Sheet 04.' : runs.upcoming ? `No run today. Next: ${runs.upcoming.title}, ${stamp(runs.upcoming.date)}.` : 'Plan complete.'}
            </p>
          )}
        </section>
        <section className="bp-callout" aria-labelledby="bp-general-title">
          <h2 id="bp-general-title" className="bp-h2">General notes</h2>
          <ol className="bp-notes">
            <li>{plural(activity.thisWeek, 'active day')} this week.</li>
            <li>{plural(activity.total, 'active day')} in the last six months.</li>
            {runs.raceDate && runs.daysToRace !== null ? <li>{(runs.daysToRace ?? 0) > 0 ? `Race day in ${plural(runs.daysToRace ?? 0, 'day')} (${stamp(runs.raceDate ?? '')}).` : 'Race day reached.'}</li> : null}
            <li>{plural(runs.history.length, 'run')} logged in total.</li>
            <li>Qty is sets × reps. Codes: UB upper, LB lower, CR core, CV cardio, FB full body, FX flexibility.</li>
          </ol>
        </section>
      </div>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Route log" onClose={() => setLogSession(null)} />
    </Sheet>
  )
}

// ─── Sheet 02: General arrangement (week) ───────────────────────────────────

export function BlueprintArrangementPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]
  const max = Math.max(1, ...plan.days.map(item => item.slots.length))

  const moveWeek = (delta: number) => {
    const next = addDays(plan.weekStart, delta)
    setStart(next)
    setSelected(next)
  }

  return (
    <Sheet labelledBy="bp-week-title">
      <header className="bp-sheet__head">
        <div>
          <p className="bp-label">Sheet 02 · General arrangement</p>
          <h1 id="bp-week-title">Week elevation</h1>
          <div className="bp-actions" role="group" aria-label="Choose week">
            <button type="button" className="bp-btn bp-btn--line" onClick={() => moveWeek(-7)}>◂ Prev</button>
            <button type="button" className="bp-btn bp-btn--line" onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}>This week</button>
            <button type="button" className="bp-btn bp-btn--line" onClick={() => moveWeek(7)}>Next ▸</button>
            <button type="button" className="bp-btn" onClick={() => setWeekBuilder(true)}>Build week</button>
          </div>
        </div>
        <TitleBlock
          title={`Week of ${fmt(plan.weekStart, { day: 'numeric', month: 'short' })}`}
          number={`TRK-W-${plan.weekStart.split('-').join('')}`}
          date={plan.weekStart}
          extra={[['Parts', String(plan.days.reduce((sum, item) => sum + item.slots.length, 0))]]}
        />
      </header>
      <div className="bp-elevation" role="group" aria-label="Days of the week">
        {plan.days.map((item, index) => (
          <button
            key={item.date}
            type="button"
            aria-pressed={item.date === day.date}
            className={cx('bp-bay', item.date === day.date && 'is-selected', item.complete && 'is-done', item.date === today && 'is-today')}
            onClick={() => setSelected(item.date)}
          >
            <span className="bp-bay__stack" aria-hidden="true">
              {item.slots.map(slot => <i key={slot.id} className={cx(slot.done && 'is-on')} style={{ height: `${Math.max(8, 100 / max)}%` }} />)}
            </span>
            <span className="bp-bay__dim">{item.slots.length}</span>
            <b>{DOW_SHORT[index]}</b>
            <small>{item.date.slice(8, 10)}</small>
          </button>
        ))}
      </div>
      <section aria-labelledby="bp-detail-title">
        <h2 id="bp-detail-title" className="bp-h2">Detail · {fmt(day.date, { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
        <PartsList day={day} plan={plan} onOpen={setDetail} />
        <SheetActions day={day} plan={plan} onBuild={setBuilder} />
      </section>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </Sheet>
  )
}

// ─── Sheet 03: Parts catalogue (library) ────────────────────────────────────

export function BlueprintPartsPage() {
  const { today } = useMode()
  const library = useLibraryBrowser(20)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  return (
    <Sheet labelledBy="bp-parts-page-title">
      <header className="bp-sheet__head">
        <div>
          <p className="bp-label">Sheet 03 · Parts catalogue</p>
          <h1 id="bp-parts-page-title">Parts catalogue</h1>
          <p className="bp-note" aria-live="polite">
            {library.list.isPending ? 'Loading catalogue…' : library.total === 0 ? 'No parts match.' : `Parts ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
          </p>
        </div>
        <TitleBlock title="Exercise library" number="TRK-P-LIB" date={today} extra={[['Page', `${library.page}/${library.totalPages}`]]} />
      </header>
      <div className="bp-toolbar">
        <label className="bp-field">
          <span>Search parts</span>
          <input type="search" value={library.query} onChange={event => library.setQuery(event.target.value)} placeholder="e.g. press, glutes" />
        </label>
        <div className="bp-codes" role="group" aria-label="Filter by type code">
          <button type="button" aria-pressed={library.type === ''} className={cx('bp-code', library.type === '' && 'is-on')} onClick={() => library.setType('')} title="All types">ALL</button>
          {EXERCISE_TYPES.map(value => (
            <button key={value} type="button" aria-pressed={library.type === value} className={cx('bp-code', library.type === value && 'is-on')} onClick={() => library.setType(value)} title={EXERCISE_TYPE_LABELS[value].label}>
              {TYPE_CODE[value]}
            </button>
          ))}
          <button type="button" aria-pressed={library.favouritesOnly} className={cx('bp-code', library.favouritesOnly && 'is-on')} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>★ FAV</button>
        </div>
      </div>
      {library.list.isError ? (
        <p className="bp-note" role="alert">{library.list.error}</p>
      ) : (
        <div className="bp-table-wrap">
          <table className="bp-table">
            <thead>
              <tr>
                <th scope="col">Part no.</th>
                <th scope="col">Description</th>
                <th scope="col">Code</th>
                <th scope="col" className="bp-hide-sm">Acts on</th>
                <th scope="col">Std qty</th>
                <th scope="col">Fav</th>
              </tr>
            </thead>
            <tbody>
              {library.items.map(exercise => (
                <tr key={exercise.id}>
                  <td className="bp-num">TRK-{String(exercise.id).padStart(4, '0')}</td>
                  <td><button type="button" className="bp-part" onClick={() => setDetail(exercise)}>{exercise.name}</button></td>
                  <td className="bp-num">{TYPE_CODE[exercise.exerciseType]}</td>
                  <td className="bp-hide-sm">{exercise.muscleAreas.slice(0, 3).map(muscleName).join(' / ')}</td>
                  <td className="bp-num">{exercise.defaultSets}×{exercise.defaultReps}</td>
                  <td>
                    <button
                      type="button"
                      className={cx('bp-fav', exercise.isFavourite && 'is-on')}
                      onClick={() => library.favourite(exercise)}
                      aria-pressed={exercise.isFavourite}
                      aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                    >
                      {exercise.isFavourite ? '★' : '☆'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {library.totalPages > 1 ? (
        <div className="bp-actions" role="group" aria-label="Pages">
          <button type="button" className="bp-btn bp-btn--line" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>◂ Prev page</button>
          <button type="button" className="bp-btn bp-btn--line" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next page ▸</button>
        </div>
      ) : null}
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </Sheet>
  )
}

// ─── Sheet 04: Route profile (marathon) ─────────────────────────────────────

function RouteProfile({ runs, sessions }: { runs: RunPlan; sessions: ModeRunSession[] }) {
  const size = (session: ModeRunSession) => session.km ?? 0
  const max = Math.max(1, ...sessions.map(size))
  const width = 700
  const height = 180
  const step = sessions.length > 0 ? width / sessions.length : width
  return (
    <svg className="bp-profile" viewBox={`0 0 ${width} ${height + 30}`} role="img" aria-label={`Route profile: ${plural(sessions.length, 'session')}, longest ${max} km`}>
      <line x1={0} y1={height} x2={width} y2={height} className="bp-profile__base" />
      {[0.25, 0.5, 0.75].map(ratio => (
        <line key={ratio} x1={0} x2={width} y1={height - height * ratio} y2={height - height * ratio} className="bp-profile__grid" />
      ))}
      {sessions.map((session, index) => {
        const h = session.isRest ? 4 : Math.max(8, (size(session) / max) * (height - 20))
        return (
          <g key={session.date}>
            <rect x={index * step + step * 0.2} y={height - h} width={step * 0.6} height={h} className={cx('bp-profile__bar', runs.isDone(session.date) && 'is-done')} />
            <text x={index * step + step / 2} y={height + 20} textAnchor="middle" className="bp-profile__label">{DOW_SHORT[session.dayOfWeek - 1]}</text>
          </g>
        )
      })}
    </svg>
  )
}

function BlueprintPlanRoute({ runs }: { runs: RunPlan }) {
  const { today } = useMode()
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const total = runs.totalWeeks

  return (
    <Sheet labelledBy="bp-route-title">
      <header className="bp-sheet__head">
        <div>
          <p className="bp-label">Sheet 04 · Route profile</p>
          <h1 id="bp-route-title">{runs.planName}</h1>
          <p className="bp-note">
            {runs.loading ? 'Loading route…' : `Week ${runs.currentWeek} of ${total} · ${runs.done}/${runs.total} sessions logged (${runs.pct}%).`}
          </p>
          <div className="bp-actions" role="group" aria-label="Choose plan week">
            <button type="button" className="bp-btn bp-btn--line" onClick={() => setWeekNum(n => Math.max(1, n - 1))} disabled={weekNum <= 1}>◂ Prev</button>
            <button type="button" className="bp-btn bp-btn--line" onClick={() => setWeekNum(runs.currentWeek)} disabled={weekNum === runs.currentWeek}>This week</button>
            <button type="button" className="bp-btn bp-btn--line" onClick={() => setWeekNum(n => Math.min(total, n + 1))} disabled={weekNum >= total}>Next ▸</button>
          </div>
        </div>
        <TitleBlock
          title={week ? `${week.phase} · wk ${weekNum}` : `Week ${weekNum}`}
          number={`TRK-R-${String(weekNum).padStart(2, '0')}`}
          date={week?.startDate ?? today}
          extra={[['Volume', week ? `${week.weeklyKm} km` : '—'], ['Race', runs.daysToRace === null ? '—' : (runs.daysToRace ?? 0) > 0 ? `T−${runs.daysToRace ?? 0} d` : 'Done']]}
        />
      </header>
      {runs.error ? <p className="bp-note" role="alert">{runs.error}</p> : null}
      <section aria-labelledby="bp-profile-title">
        <h2 id="bp-profile-title" className="bp-h2">Elevation · week {weekNum}{week ? ` — ${week.focus}` : ''}</h2>
        <RouteProfile runs={runs} sessions={sessions} />
        <div className="bp-table-wrap">
          <table className="bp-table">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Session</th>
                <th scope="col" className="bp-hide-sm">Spec</th>
                <th scope="col">Log</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map(session => {
                const done = runs.isDone(session.date)
                return (
                  <tr key={session.date} className={cx(done && 'is-done')}>
                    <td className="bp-num">{DOW_SHORT[session.dayOfWeek - 1]} {stamp(session.date).slice(0, 5)}</td>
                    <td>{session.title}</td>
                    <td className="bp-hide-sm">{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest' : sessionTargets(session)}</td>
                    <td>
                      {session.isRest ? '—' : (
                        <button type="button" className="bp-check" onClick={() => setLogSession(session)} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}>
                          {done ? 'OK' : 'LOG'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="bp-phases-title">
        <h2 id="bp-phases-title" className="bp-h2">Phases of record</h2>
        <div className="bp-table-wrap">
          <table className="bp-table">
            <thead>
              <tr><th scope="col">Phase</th><th scope="col">Weeks</th><th scope="col">Logged</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {runs.phases.map(phase => (
                <tr key={phase.num} className={cx(phase.complete && 'is-done')}>
                  <td>{phase.num}. {phase.name}</td>
                  <td className="bp-num">{phase.firstWeek}–{phase.lastWeek}</td>
                  <td className="bp-num">{phase.done}/{phase.total}</td>
                  <td>{phase.complete ? 'SIGNED OFF' : weekNum >= phase.firstWeek && weekNum <= phase.lastWeek ? 'IN WORK' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <RunLogDialog runs={runs} session={logSession} eyebrow="Route log" onClose={() => setLogSession(null)} />
    </Sheet>
  )
}

export function BlueprintRoutePage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <>
      {runs.active ? <BlueprintPlanRoute runs={runs} /> : (
        <Sheet labelledBy="bp-route-title">
          <header className="bp-sheet__head">
            <div>
              <p className="bp-label">Sheet 04 · Route profile</p>
              <h1 id="bp-route-title">{runs.loading ? 'Loading route…' : 'No route on file'}</h1>
              <p className="bp-note">Log any run below, or issue a plan of record from the catalogue.</p>
            </div>
            <TitleBlock title="Running" number="TRK-R-NONE" date={today} extra={[['Runs', String(runs.history.length)]]} />
          </header>
          {runs.error ? <p className="bp-note" role="alert">{runs.error}</p> : null}
        </Sheet>
      )}
      <RunningPanel runs={runs} />
    </>
  )
}
