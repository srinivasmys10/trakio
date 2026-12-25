import { useCallback, useState } from 'react'
import { addDays } from '../format'
import type { ModeSlot, WeekPlan } from '../data'

// ─── Relay local club board ─────────────────────────────────────────────────
// Relay is a personal, on-device notebook for the people you actually train
// with. Teammates never sign in and cannot see it: there is no backend or
// sync, and the roster, baton, cheers and shareable copy all live in this
// browser under a key scoped to the signed-in user. Your own training still
// comes from real Trakio data; only the crew toggles you enter are stored here.

export type RelayGoal = 'sessions' | 'km'

export interface CrewMember {
  id: string
  name: string
  /** Event, leg or friendly note shown under the name. */
  role: string
  /** Weekly session commitment (1–7). */
  sessionsTarget: number
  /** Weekly kilometre commitment. */
  kmTarget: number
  /** Jersey colour index 0–5. */
  color: number
  joinedOn: string
  /** ISO dates on which this member completed a session. */
  doneDates: string[]
}

export interface RelayPass {
  date: string
  from: string
  to: string
}

export interface SharedTemplateDay {
  date: string
  label: string
  done: boolean
}

export interface SharedTemplate {
  createdAt: string
  weekStart: string
  title: string
  days: SharedTemplateDay[]
}

export interface RelayCheer {
  count: number
  /** Week the count belongs to; resets when a new week starts. */
  weekStart: string
}

export interface RelayState {
  joined: boolean
  goal: RelayGoal
  targets: { sessions: number; km: number }
  members: CrewMember[]
  /** 'me' or a crew member id. */
  batonHolder: string
  passes: RelayPass[]
  cheers: Record<string, RelayCheer>
  sharedTemplate: SharedTemplate | null
}

export const MAX_CREW = 12

export const EMPTY_RELAY: RelayState = {
  joined: false,
  goal: 'sessions',
  targets: { sessions: 18, km: 80 },
  members: [],
  batonHolder: 'me',
  passes: [],
  cheers: {},
  sharedTemplate: null,
}

const KEY_PREFIX = 'trakio:relay:v1'

export function relayKey(userId: string | null): string {
  return `${KEY_PREFIX}:${userId ?? 'guest'}`
}

function cleanMember(raw: unknown, index: number): CrewMember | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim()) return null
  const sessionsTarget = typeof item.sessionsTarget === 'number' && Number.isFinite(item.sessionsTarget)
    ? Math.min(7, Math.max(1, Math.round(item.sessionsTarget)))
    : 3
  const kmTarget = typeof item.kmTarget === 'number' && Number.isFinite(item.kmTarget)
    ? Math.min(300, Math.max(0, Math.round(item.kmTarget * 10) / 10))
    : Math.round((sessionsTarget * 5) * 10) / 10
  const doneDates = Array.isArray(item.doneDates)
    ? Array.from(new Set(item.doneDates.filter((date): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)))).slice(-400)
    : []
  return {
    id: item.id,
    name: item.name.trim().slice(0, 40),
    role: typeof item.role === 'string' ? item.role.slice(0, 40) : '',
    sessionsTarget,
    kmTarget,
    color: typeof item.color === 'number' && Number.isFinite(item.color)
      ? Math.min(5, Math.max(0, Math.round(item.color)))
      : index % 6,
    joinedOn: typeof item.joinedOn === 'string' ? item.joinedOn : '',
    doneDates,
  }
}

export function sanitizeRelay(raw: unknown): RelayState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_RELAY, targets: { ...EMPTY_RELAY.targets }, members: [], passes: [], cheers: {} }
  const source = raw as Record<string, unknown>
  const rawMembers = Array.isArray(source.members) ? source.members : []
  const members = rawMembers
    .map((item, index) => cleanMember(item, index))
    .filter((item): item is CrewMember => item !== null)
    .slice(0, MAX_CREW)
  const ids = new Set(members.map(member => member.id))
  const rawTargets = source.targets && typeof source.targets === 'object' ? source.targets as Record<string, unknown> : {}
  const sessionsTarget = typeof rawTargets.sessions === 'number' && Number.isFinite(rawTargets.sessions)
    ? Math.min(200, Math.max(1, Math.round(rawTargets.sessions)))
    : EMPTY_RELAY.targets.sessions
  const kmTarget = typeof rawTargets.km === 'number' && Number.isFinite(rawTargets.km)
    ? Math.min(2000, Math.max(1, Math.round(rawTargets.km * 10) / 10))
    : EMPTY_RELAY.targets.km
  const rawBaton = typeof source.batonHolder === 'string' ? source.batonHolder : 'me'
  const batonHolder = rawBaton === 'me' || ids.has(rawBaton) ? rawBaton : 'me'
  const passes: RelayPass[] = Array.isArray(source.passes)
    ? source.passes.flatMap((entry): RelayPass[] => {
      if (!entry || typeof entry !== 'object') return []
      const row = entry as Record<string, unknown>
      if (typeof row.date !== 'string' || typeof row.from !== 'string' || typeof row.to !== 'string') return []
      return [{ date: row.date, from: row.from, to: row.to }]
    }).slice(-80)
    : []
  const cheers: Record<string, RelayCheer> = {}
  if (source.cheers && typeof source.cheers === 'object') {
    for (const [memberId, value] of Object.entries(source.cheers as Record<string, unknown>)) {
      if (!ids.has(memberId) || !value || typeof value !== 'object') continue
      const row = value as Record<string, unknown>
      if (typeof row.count !== 'number' || !Number.isFinite(row.count) || typeof row.weekStart !== 'string') continue
      cheers[memberId] = { count: Math.max(0, Math.round(row.count)), weekStart: row.weekStart }
    }
  }
  let sharedTemplate: SharedTemplate | null = null
  if (source.sharedTemplate && typeof source.sharedTemplate === 'object') {
    const template = source.sharedTemplate as Record<string, unknown>
    if (typeof template.createdAt === 'string' && typeof template.weekStart === 'string' && Array.isArray(template.days)) {
      const days: SharedTemplateDay[] = template.days.flatMap((entry): SharedTemplateDay[] => {
        if (!entry || typeof entry !== 'object') return []
        const row = entry as Record<string, unknown>
        if (typeof row.date !== 'string') return []
        return [{
          date: row.date,
          label: typeof row.label === 'string' ? row.label.slice(0, 80) : 'Session',
          done: row.done === true,
        }]
      }).slice(0, 7)
      sharedTemplate = {
        createdAt: template.createdAt,
        weekStart: template.weekStart,
        title: typeof template.title === 'string' ? template.title.slice(0, 80) : 'Shared week',
        days,
      }
    }
  }
  return {
    joined: source.joined === true,
    goal: source.goal === 'km' ? 'km' : 'sessions',
    targets: { sessions: sessionsTarget, km: kmTarget },
    members,
    batonHolder,
    passes,
    cheers,
    sharedTemplate,
  }
}

export function loadRelay(userId: string | null): RelayState {
  try {
    if (typeof localStorage === 'undefined') return { ...EMPTY_RELAY, targets: { ...EMPTY_RELAY.targets } }
    const raw = localStorage.getItem(relayKey(userId))
    if (!raw) return { ...EMPTY_RELAY, targets: { ...EMPTY_RELAY.targets } }
    return sanitizeRelay(JSON.parse(raw) as unknown)
  } catch {
    return { ...EMPTY_RELAY, targets: { ...EMPTY_RELAY.targets } }
  }
}

export function saveRelay(userId: string | null, state: RelayState): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(relayKey(userId), JSON.stringify(state))
  } catch {
    /* Storage can be full or blocked (private mode). The board still works for this visit. */
  }
}

export type UpdateRelay = (updater: (previous: RelayState) => RelayState) => void

export function useRelayState(userId: string | null): [RelayState, UpdateRelay] {
  // Keep the owner alongside the value so an account switch reads the new
  // user's board instead of carrying the previous user's state forward.
  const [snapshot, setSnapshot] = useState(() => ({ owner: userId, value: loadRelay(userId) }))
  const state = snapshot.owner === userId ? snapshot.value : loadRelay(userId)
  const update = useCallback<UpdateRelay>((updater) => {
    setSnapshot(previous => {
      const base = previous.owner === userId ? previous.value : loadRelay(userId)
      const next = updater(base)
      saveRelay(userId, next)
      return { owner: userId, value: next }
    })
  }, [userId])
  return [state, update]
}

// ─── Helpers (pure) ──────────────────────────────────────────────────────────

export function weekPassCount(relay: RelayState, weekStart: string): number {
  return relay.passes.filter(entry => entry.date >= weekStart).length
}

/** Weekly cheers for a member; a cheer from an earlier week counts as zero. */
export function cheerCount(relay: RelayState, memberId: string, weekStart: string): number {
  const entry = relay.cheers[memberId]
  if (!entry || entry.weekStart !== weekStart) return 0
  return entry.count
}

export function newMemberId(): string {
  return `crew_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export const JERSEY_NAMES = ['Cobalt', 'Relay orange', 'Pine', 'Plum', 'Gold', 'Slate'] as const

export function crewName(members: readonly CrewMember[], id: string): string {
  if (id === 'me') return 'You'
  return members.find(member => member.id === id)?.name ?? 'You'
}

/** The seven ISO dates Mon–Sun of the week starting at weekStart. */
export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
}

export function memberWeekDone(member: CrewMember, dates: readonly string[]): number {
  const set = new Set(dates)
  return member.doneDates.filter(date => set.has(date)).length
}

/** Honest estimate: spread the member's weekly km target evenly across their committed sessions. */
export function kmPerDoneDay(member: Pick<CrewMember, 'kmTarget' | 'sessionsTarget'>): number {
  const perDay = member.sessionsTarget > 0 ? member.kmTarget / member.sessionsTarget : 0
  return Math.round(perDay * 10) / 10
}

export function memberWeekKm(member: CrewMember, dates: readonly string[]): number {
  const km = memberWeekDone(member, dates) * kmPerDoneDay(member)
  return Math.round(km * 10) / 10
}

export function crewWeekSessions(members: readonly CrewMember[], dates: readonly string[]): number {
  return members.reduce((sum, member) => sum + memberWeekDone(member, dates), 0)
}

export function crewWeekKm(members: readonly CrewMember[], dates: readonly string[]): number {
  return Math.round(members.reduce((sum, member) => sum + memberWeekKm(member, dates), 0) * 10) / 10
}

/** My real completed days this week: any logged activity or a completed day on the plan. */
export function myActiveDates(
  dates: readonly string[],
  activityByDate: ReadonlyMap<string, number>,
  plan: Pick<WeekPlan, 'dayFor'>,
): Set<string> {
  const done = new Set<string>()
  for (const date of dates) {
    if ((activityByDate.get(date) ?? 0) > 0 || plan.dayFor(date).complete) done.add(date)
  }
  return done
}

/** Builds a shareable snapshot of my real week to show the crew (stored locally only). */
export function buildSharedTemplate(
  today: string,
  weekStart: string,
  dates: readonly string[],
  plan: Pick<WeekPlan, 'dayFor'>,
  activityByDate: ReadonlyMap<string, number>,
  runsDoneDates: ReadonlySet<string>,
): SharedTemplate {
  const days: SharedTemplateDay[] = dates.map(date => {
    const day = plan.dayFor(date)
    const slots: ModeSlot[] = day.slots
    const names = slots.map(slot => slot.exercise.name)
    const active = (activityByDate.get(date) ?? 0) > 0
    let label = 'Rest'
    if (names.length > 0) label = `${names.slice(0, 2).join(' + ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`
    else if (runsDoneDates.has(date)) label = 'Run logged'
    else if (active) label = 'Training logged'
    else if (day.complete) label = 'Day complete'
    const done = day.complete || date < today ? (day.complete || active || runsDoneDates.has(date) || slots.some(slot => slot.done)) : (day.complete || active || runsDoneDates.has(date))
    return { date, label, done }
  })
  return {
    createdAt: new Date().toISOString(),
    weekStart,
    title: `My week · ${startLabel(weekStart)}`,
    days,
  }
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function isoParts(iso: string): { date: Date; day: number; month: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return null
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return null
  const month = SHORT_MONTHS[Number(match[2]) - 1]
  if (!month) return null
  return { date, day: Number(match[3]), month }
}

function startLabel(weekStart: string): string {
  const parts = isoParts(weekStart)
  if (!parts) return weekStart
  return `${parts.day} ${parts.month}`
}

function dayLabel(iso: string): string {
  const parts = isoParts(iso)
  if (!parts) return iso
  return `${SHORT_DAYS[parts.date.getDay()]}, ${parts.day} ${parts.month}`
}

export function sharedTemplateText(template: SharedTemplate): string {
  const lines = [
    `${template.title} — relay week of ${startLabel(template.weekStart)}`,
    ...template.days.map(day => `${dayLabel(day.date)}: ${day.label}${day.done ? ' [done]' : ''}`),
    'Copied from my Trakio Relay board (local note — nothing was sent automatically).',
  ]
  return lines.join('\n')
}
