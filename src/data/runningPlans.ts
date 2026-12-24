import {
  buildSub330Weeks, PLAN_START_DATE, weekKm,
  type MarathonPlanDefinition, type MarathonSession, type MarathonWeek, type SessionType,
} from './marathonPlan'

// ─────────────────────────────────────────────────────────────────────────────
// Prebuilt running plans
// Plans are templates: they are dated when a user starts one on a Monday.
// The detailed 26-week sub-3:30 marathon keeps its own definitions; the other
// plans are generated from a weekly pattern.
// ─────────────────────────────────────────────────────────────────────────────

export interface RunningPlanTemplate {
  id: string
  name: string
  goal: string
  level: string
  weeks: number
  description: string
  /** True when the last week ends with a race-day session. */
  hasRace: boolean
  build: (startDate: string) => MarathonWeek[]
}

// ─── Generated plans ──────────────────────────────────────────────────────────

interface DraftSession {
  week: number
  /** 1 = Monday … 7 = Sunday */
  day: number
  type: SessionType
  title: string
  description: string
  km?: number
  durationMin?: number
  pace?: string
}

interface PlanDraft {
  id: string
  name: string
  goal: string
  level: string
  weeks: number
  description: string
  targetLabel: 'race_day' | null
  sessions: DraftSession[]
}

interface SessionOptions {
  distKm?: number
  durationMin?: number
  pace?: string
}

function buildPlan(def: Omit<PlanDraft, 'sessions'>): PlanDraft {
  return { ...def, sessions: [] }
}

function add(
  plan: PlanDraft,
  week: number,
  day: number,
  type: SessionType,
  title: string,
  description: string,
  options: SessionOptions = {},
): void {
  plan.sessions.push({
    week, day, type, title, description,
    km: options.distKm !== undefined ? Math.round(options.distKm * 10) / 10 : undefined,
    durationMin: options.durationMin,
    pace: options.pace,
  })
}

// ─── Base builder — 8 weeks ──────────────────────────────────────────────────

function basePlan(): PlanDraft {
  const plan = buildPlan({
    id: 'base-8',
    name: 'Aerobic Base Builder',
    goal: 'Base',
    level: 'Beginner',
    weeks: 8,
    description:
      'Eight weeks of unhurried running to build a durable aerobic engine. Four runs a week, one gentle quality touch, and room to breathe. Finish with a 5K benchmark.',
    targetLabel: null,
  })
  const easy = [3.5, 4, 4, 4.5, 4.5, 5, 5, 4]
  const long = [5, 5.5, 6, 5, 6.5, 7, 7.5, 5]
  for (let week = 1; week <= 8; week += 1) {
    add(plan, week, 2, 'easy', 'Easy run', 'Conversational pace. Finish with four relaxed 20-second strides.', { distKm: easy[week - 1] })
    add(plan, week, 4, week === 8 ? 'tempo' : week % 2 === 0 ? 'tempo' : 'easy', week % 2 === 0 ? 'Steady effort' : 'Easy + strides', week % 2 === 0 ? 'Warm up 10 minutes, then 15–20 minutes steady — comfortably hard, never ragged.' : 'Easy running with six light strides at the end. Keep it playful.', { distKm: easy[week - 1] + (week % 2 === 0 ? 0.5 : 0) })
    add(plan, week, 6, 'easy', 'Easy shakeout', 'Short and soft. Loosen the legs before the long run.', { distKm: Math.max(3, easy[week - 1] - 1) })
    if (week === 8) {
      add(plan, week, 7, 'tempo', '5K benchmark', 'A controlled 5K time trial. Start conservative, finish with a little left in the tank.', { distKm: 5, pace: 'Even effort' })
    } else {
      add(plan, week, 7, 'long', 'Long easy run', 'Keep the effort easy and the cadence light. Walk if you need to — time on feet is the win.', { distKm: long[week - 1] })
    }
  }
  return plan
}

// ─── 5K — 8 weeks ────────────────────────────────────────────────────────────

function fiveKPlan(): PlanDraft {
  const plan = buildPlan({
    id: '5k-8',
    name: 'First 5K, Faster',
    goal: '5K',
    level: 'Beginner–Intermediate',
    weeks: 8,
    description:
      'A friendly on-ramp to structured speed. One interval or tempo session a week, easy mileage in between, and a 5K race day at the end.',
    targetLabel: 'race_day',
  })
  const easy = [4, 4, 4.5, 4.5, 5, 5, 4.5, 3]
  const long = [5, 6, 6.5, 7, 7.5, 8, 7, 3]
  for (let week = 1; week <= 8; week += 1) {
    const quality = week <= 2
      ? { type: 'intervals' as const, title: 'Strides & 400s', desc: '2 km easy, then 6 x 400 m at 5K effort with 200 m float recoveries, 1 km cool-down.' }
      : week <= 4
        ? { type: 'intervals' as const, title: '800 m repeats', desc: '2 km easy, then 5 x 800 m at 5K effort with 2 min easy recovery, 1 km cool-down.' }
        : week <= 6
          ? { type: 'tempo' as const, title: 'Tempo sandwich', desc: '2 km easy, 3 km at threshold, 1 km easy. Smooth and controlled.' }
          : { type: 'intervals' as const, title: 'Race sharpeners', desc: '2 km easy, then 4 x 400 m at faster than 5K pace with full recoveries, 1 km cool-down.' }
    if (week === 8) {
      add(plan, week, 2, 'easy', 'Easy run', 'Relaxed legs. Six light strides at the end.', { distKm: 3 })
      add(plan, week, 4, 'intervals', 'Race sharpeners', '2 km easy, then 4 x 400 m at faster than 5K pace with full recoveries.', { distKm: 5 })
      add(plan, week, 6, 'recovery', 'Shakeout', 'Very easy, short and loose.', { distKm: 2.5 })
      add(plan, week, 7, 'race', 'Race day — 5K', 'Start controlled, lock into even effort and save your kick for the final kilometre.', { distKm: 5, pace: 'Even effort' })
    } else {
      add(plan, week, 2, quality.type, quality.title, quality.desc, { distKm: 6 + Math.floor(week / 2) * 0.5 })
      add(plan, week, 4, 'easy', 'Easy run', 'Conversational pace. Keep the shoulders relaxed.', { distKm: easy[week - 1] })
      add(plan, week, 6, 'recovery', 'Recovery jog', 'Short and gentle, or cross-train if the legs are heavy.', { distKm: Math.max(3, easy[week - 1] - 1.5) })
      add(plan, week, 7, 'long', 'Weekend long run', 'Easy effort. Practice steady fuelling and relaxed form.', { distKm: long[week - 1] })
    }
  }
  return plan
}

// ─── 10K — 10 weeks ──────────────────────────────────────────────────────────

function tenKPlan(): PlanDraft {
  const plan = buildPlan({
    id: '10k-10',
    name: '10K Strong',
    goal: '10K',
    level: 'Intermediate',
    weeks: 10,
    description:
      'Ten weeks mixing threshold work and longer intervals to make 10K feel comfortably hard. Race day closes the block.',
    targetLabel: 'race_day',
  })
  const long = [8, 9, 10, 8, 11, 12, 10, 13, 10, 5]
  const easy = [5, 5.5, 6, 5, 6, 6.5, 5.5, 6, 4.5, 3]
  for (let week = 1; week <= 10; week += 1) {
    if (week === 10) {
      add(plan, week, 2, 'easy', 'Easy run', 'Relaxed legs with a few light strides.', { distKm: 5 })
      add(plan, week, 4, 'intervals', 'Race sharpeners', '2 km easy, 5 x 400 m at 5K effort with full recoveries, 1 km cool-down.', { distKm: 6 })
      add(plan, week, 6, 'recovery', 'Shakeout', 'Fifteen easy minutes to keep the legs moving.', { distKm: 3 })
      add(plan, week, 7, 'race', 'Race day — 10K', 'Settle into goal effort in the first 2 km, stay patient through 7 km, then empty the tank.', { distKm: 10, pace: 'Even or slight negative split' })
      continue
    }
    const quality = week % 3 === 1
      ? { type: 'intervals' as const, title: 'Track intervals', desc: week <= 4 ? '2 km easy, 5 x 600 m at 5K effort, 90 sec recoveries, 1 km cool-down.' : '2 km easy, 6 x 800 m at 5K–10K effort with 2 min recoveries, 1 km cool-down.' }
      : week % 3 === 2
        ? { type: 'tempo' as const, title: 'Threshold tempo', desc: week <= 4 ? '2 km easy, 15 minutes at threshold, 1 km easy.' : '2 km easy, 25 minutes at threshold, 1 km easy. Hold a rhythm you could repeat.' }
        : { type: 'tempo' as const, title: 'Progressive tempo', desc: '2 km easy, then 4 km building from marathon effort to threshold, 1 km easy.' }
    add(plan, week, 2, quality.type, quality.title, quality.desc, { distKm: 7 + Math.floor(week / 2) * 0.5 })
    add(plan, week, 4, 'easy', 'Easy run', 'Conversational pace, quick light feet.', { distKm: easy[week - 1] })
    add(plan, week, 6, 'recovery', 'Recovery jog', 'Short, easy, optional. Choose rest if you feel flat.', { distKm: Math.max(3, easy[week - 1] - 1.5) })
    add(plan, week, 7, 'long', 'Long run', 'Steady and patient. Finish the last 10 minutes at a confident, controlled effort.', { distKm: long[week - 1] })
  }
  return plan
}

// ─── Half marathon — 12 weeks ────────────────────────────────────────────────

function halfPlan(): PlanDraft {
  const plan = buildPlan({
    id: 'half-12',
    name: 'Half Marathon, Confident',
    goal: 'Half marathon',
    level: 'Intermediate',
    weeks: 12,
    description:
      'Twelve weeks to a strong 21.1 km. Midweek threshold and interval sessions support a gradually building long run, with a two-week taper.',
    targetLabel: 'race_day',
  })
  const long = [12, 13, 15, 12, 16, 18, 14, 19, 20, 16, 12, 6]
  for (let week = 1; week <= 12; week += 1) {
    if (week === 12) {
      add(plan, week, 2, 'easy', 'Easy run', 'Short and relaxed, six light strides.', { distKm: 5 })
      add(plan, week, 3, 'intervals', 'Leg openers', '2 km easy, 4 x 400 m at 5K effort, full recoveries.', { distKm: 5 })
      add(plan, week, 4, 'recovery', 'Shakeout', 'Fifteen minutes very easy.', { distKm: 3 })
      add(plan, week, 7, 'race', 'Race day — half marathon', 'Start 5–10 seconds per kilometre slower than goal pace. Fuel early and often, then race the last 5 km.', { distKm: 21.0975, pace: 'Goal pace' })
      continue
    }
    const taper = week >= 10
    const quality = week % 3 === 1
      ? { type: 'intervals' as const, title: 'Intervals', desc: taper ? '2 km easy, 4 x 800 m at 10K effort, 2 min recoveries, 1 km easy.' : '2 km easy, 6 x 800 m at 5K–10K effort, 2 min recoveries, 1 km easy.' }
      : week % 3 === 2
        ? { type: 'tempo' as const, title: 'Threshold blocks', desc: taper ? '2 km easy, 2 x 8 minutes at threshold with 2 min float, 1 km easy.' : '2 km easy, 3 x 10 minutes at threshold with 2 min float, 1 km easy.' }
        : { type: 'tempo' as const, title: 'Progressive long tempo', desc: '2 km easy, then 30–40 minutes progressing from steady to threshold, 1 km easy.' }
    add(plan, week, 2, quality.type, quality.title, quality.desc, { distKm: taper ? 7 : 8 + Math.floor(week / 3) * 0.5 })
    add(plan, week, 3, 'easy', 'Easy run', 'Soft legs, easy breathing.', { distKm: taper ? 4 : 5.5 })
    add(plan, week, 4, 'easy', 'Easy + strides', 'Easy running with six relaxed 20-second strides.', { distKm: 4.5 })
    const longSession = week === 11
      ? { type: 'tempo' as const, title: 'Race-pace dress rehearsal', desc: '2 km easy, 8 km at goal half-marathon pace, 2 km easy. Practice kit, fuelling and pacing.', dist: 12 }
      : { type: 'long' as const, title: week === 9 ? 'Peak long run' : 'Long run', desc: week === 9 ? 'The biggest run of the block. Steady effort, practice race fuelling every 35–40 minutes.' : 'Easy to steady. Time on feet, not hero pace.', dist: long[week - 1] }
    add(plan, week, 7, longSession.type, longSession.title, longSession.desc, { distKm: longSession.dist })
  }
  return plan
}

const REST: MarathonSession = {
  type: 'rest',
  title: 'Rest day',
  description: 'No running. Walk, stretch or rest completely.',
}

function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/** Phase for week `n` of a `total`-week plan: Base, Build, Peak, then Taper / Race Week. */
function phaseFor(n: number, total: number, hasRace: boolean): { phase: string; phaseNum: number; focus: string } {
  if (hasRace && n === total) return { phase: 'Race Week', phaseNum: 4, focus: 'Freshen up and race.' }
  const taperStart = hasRace ? total - (total >= 12 ? 2 : 1) : total + 1
  if (n >= taperStart) return { phase: 'Taper', phaseNum: 3, focus: 'Less volume, keep a little sharpness.' }
  const span = Math.max(1, taperStart - 1)
  if (n <= Math.ceil(span / 3)) return { phase: 'Base', phaseNum: 1, focus: 'Easy volume and consistency.' }
  if (n <= Math.ceil((span * 2) / 3)) return { phase: 'Development', phaseNum: 2, focus: 'Add quality: tempo and intervals.' }
  return { phase: 'Peak Training', phaseNum: 2, focus: 'Longest runs and race-specific work.' }
}

function draftToWeeks(draft: PlanDraft, startDate: string): MarathonWeek[] {
  const hasRace = draft.targetLabel === 'race_day'
  const weeks: MarathonWeek[] = []
  // Phase numbers are renumbered in order so they always run 1, 2, 3…
  const phaseNums = new Map<string, number>()
  for (let n = 1; n <= draft.weeks; n++) {
    const wStart = addDaysISO(startDate, (n - 1) * 7)
    const info = phaseFor(n, draft.weeks, hasRace)
    if (!phaseNums.has(info.phase)) phaseNums.set(info.phase, phaseNums.size + 1)
    const days = Array.from({ length: 7 }, (_, dayIndex) => {
      const spec = draft.sessions.find(s => s.week === n && s.day === dayIndex + 1)
      const session: MarathonSession = spec
        ? {
            type: spec.type,
            title: spec.title,
            description: spec.description,
            km: spec.km,
            pace: spec.pace,
            duration: spec.durationMin ? `${spec.durationMin} min` : undefined,
          }
        : REST
      return { date: addDaysISO(wStart, dayIndex), weekNum: n, dayIndex, session }
    })
    weeks.push({
      weekNum: n,
      startDate: wStart,
      phase: info.phase,
      phaseNum: phaseNums.get(info.phase) ?? 1,
      weeklyKm: weekKm(days.map(day => day.session)),
      focus: info.focus,
      days,
    })
  }
  return weeks
}

function fromDraft(draft: PlanDraft): RunningPlanTemplate {
  return {
    id: draft.id,
    name: draft.name,
    goal: draft.goal,
    level: draft.level,
    weeks: draft.weeks,
    description: draft.description,
    hasRace: draft.targetLabel === 'race_day',
    build: (start) => draftToWeeks(draft, start),
  }
}

// ─── Catalogue ────────────────────────────────────────────────────────────────

export const LEGACY_MARATHON_ID = 'sub-3-30'

export const RUNNING_PLANS: readonly RunningPlanTemplate[] = [
  fromDraft(basePlan()),
  fromDraft(fiveKPlan()),
  fromDraft(tenKPlan()),
  fromDraft(halfPlan()),
  {
    id: LEGACY_MARATHON_ID,
    name: 'Sub-3:30 Marathon',
    goal: 'Marathon',
    level: 'Advanced',
    weeks: 26,
    description: '26 weeks to a sub-3:30 marathon at 5:00/km: base, development, peak, sharpening, taper and race week, with strength and mobility work.',
    hasRace: true,
    build: buildSub330Weeks,
  },
]

export function getRunningPlan(id: string | null | undefined): RunningPlanTemplate | null {
  return RUNNING_PLANS.find(plan => plan.id === id) ?? null
}

/**
 * The key progress is stored under (`marathon_completions.plan_id`, run logs).
 * Each start gets its own key so restarting a plan never reuses old ticks. The
 * original marathon keeps its old key so existing progress carries over.
 */
export function progressKeyFor(planId: string, startDate: string): string {
  if (planId === LEGACY_MARATHON_ID && startDate === PLAN_START_DATE) return LEGACY_MARATHON_ID
  return `${planId}@${startDate}`
}

/** A dated plan for an enrolment. */
export function datedPlan(template: RunningPlanTemplate, startDate: string, progressKey: string): MarathonPlanDefinition {
  const weeks = template.build(startDate)
  const lastDay = weeks[weeks.length - 1]?.days[6]?.date ?? startDate
  const race = weeks.flatMap(week => week.days).find(day => day.session.type === 'race')
  return {
    id: progressKey,
    name: template.name,
    description: template.description,
    startDate,
    raceDate: race?.date ?? lastDay,
    weeks,
  }
}

/** Monday on or before an ISO date. */
export function mondayOnOrBefore(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return addDaysISO(iso, -((dt.getDay() + 6) % 7))
}

// ─── Choosing a start date ────────────────────────────────────────────────────

/** How far back a plan may start (to pick up one already under way) and how far ahead. */
export const START_WEEKS_BACK = 26
export const START_WEEKS_AHEAD = 52

export type StartMode = 'start' | 'race'

export interface StartChoice {
  /** The Monday week 1 starts on, or null when the input is not usable. */
  startDate: string | null
  /** Race day (race plans) or the plan's last day (other plans). */
  endDate: string | null
  /** Why the choice cannot be used. */
  error: string | null
  /** Something the user should know, e.g. that the date was moved to a Monday. */
  note: string | null
}

function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

export function isMonday(iso: string): boolean {
  return isISODate(iso) && mondayOnOrBefore(iso) === iso
}

/** The last day of a plan started on `startDate` (its Sunday; race day for race plans). */
export function planEndDate(template: Pick<RunningPlanTemplate, 'weeks'>, startDate: string): string {
  return addDaysISO(startDate, template.weeks * 7 - 1)
}

/** The Monday a plan must start on so its last Sunday falls in the week of `date`. */
export function startForEndDate(template: Pick<RunningPlanTemplate, 'weeks'>, date: string): string {
  return addDaysISO(mondayOnOrBefore(date), -(template.weeks - 1) * 7)
}

/** Earliest and latest Mondays a plan may start on. */
export function startBounds(today: string): { earliest: string; latest: string } {
  const thisMonday = mondayOnOrBefore(today)
  return {
    earliest: addDaysISO(thisMonday, -7 * START_WEEKS_BACK),
    latest: addDaysISO(thisMonday, 7 * START_WEEKS_AHEAD),
  }
}

/** Checks a Monday start for a plan. Returns an error message, or null when it is fine. */
export function validateStart(template: Pick<RunningPlanTemplate, 'weeks'>, startDate: string, today: string): string | null {
  if (!isMonday(startDate)) return 'Plans start on a Monday.'
  const { earliest, latest } = startBounds(today)
  if (startDate < earliest) return `Choose a start within the last ${START_WEEKS_BACK} weeks.`
  if (startDate > latest) return 'Choose a start within the next year.'
  if (planEndDate(template, startDate) < today) return 'That plan would already be over. Choose a later date.'
  return null
}

/**
 * Turns the date picker's input into a start date. In 'start' mode any date is
 * moved back to its Monday; in 'race' mode the plan is worked back so its last
 * Sunday (race day for race plans) falls in the chosen date's week.
 */
export function resolveStart(
  template: Pick<RunningPlanTemplate, 'weeks' | 'hasRace'>,
  mode: StartMode,
  value: string,
  today: string,
): StartChoice {
  if (!isISODate(value)) return { startDate: null, endDate: null, error: 'Choose a date.', note: null }
  const startDate = mode === 'start' ? mondayOnOrBefore(value) : startForEndDate(template, value)
  const endDate = planEndDate(template, startDate)
  const error = validateStart(template, startDate, today)
  let note: string | null = null
  if (mode === 'start' && startDate !== value) note = 'Plans start on a Monday, so week 1 starts the Monday before.'
  if (mode === 'race' && endDate !== value) {
    note = template.hasRace
      ? 'The plan’s race session is on a Sunday, so it falls on the Sunday of that week.'
      : 'Plans finish on a Sunday, so it ends on the Sunday of that week.'
  }
  if (!error && startDate < mondayOnOrBefore(today)) {
    note = [note, 'Earlier sessions start unticked; tick the ones you have done.'].filter(Boolean).join(' ')
  }
  return { startDate: error ? null : startDate, endDate, error, note }
}

/** Start choices offered when starting a plan: this week's Monday and next Monday. */
export function startOptions(today: string): { thisWeek: string; nextWeek: string } {
  const thisWeek = mondayOnOrBefore(today)
  return { thisWeek, nextWeek: addDaysISO(thisWeek, 7) }
}
