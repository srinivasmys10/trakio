import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_RELAY,
  MAX_CREW,
  buildSharedTemplate,
  cheerCount,
  crewName,
  crewWeekKm,
  crewWeekSessions,
  loadRelay,
  memberWeekDone,
  newMemberId,
  relayKey,
  sanitizeRelay,
  saveRelay,
  sharedTemplateText,
  weekDates,
  type CrewMember,
  type RelayState,
} from './storage'
import type { WeekPlan } from '../data'

function member(overrides: Partial<CrewMember> = {}): CrewMember {
  return {
    id: 'crew_1',
    name: 'Priya',
    role: 'Anchor leg',
    sessionsTarget: 4,
    kmTarget: 40,
    color: 1,
    joinedOn: '2026-12-21',
    doneDates: ['2026-12-22', '2026-12-24'],
    ...overrides,
  }
}

const memory = new Map<string, string>()
const storage = {
  get length() { return memory.size },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.get(key) ?? null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key) },
  setItem: (key: string, value: string) => { memory.set(key, value) },
}

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('localStorage', storage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Relay local board state', () => {
  it('sanitizes malformed input and caps roster size and ranges', () => {
    const raw = {
      joined: true,
      goal: 'km',
      targets: { sessions: 9999, km: 5000 },
      members: [
        { ...member(), sessionsTarget: 99, kmTarget: 999, color: 99 },
        ...Array.from({ length: MAX_CREW + 3 }, (_, index) => member({ id: `crew_${index + 2}`, name: `M${index}` })),
        { id: 'bad', name: '   ' },
      ],
      batonHolder: 'crew_1',
      passes: [{ date: '2026-12-22', from: 'me', to: 'crew_1' }, { date: 7 }],
      cheers: { crew_1: { count: 2, weekStart: '2026-12-21' }, missing: { count: 3, weekStart: '2026-12-21' } },
      sharedTemplate: {
        createdAt: '2026-12-25T08:00:00.000Z',
        weekStart: '2026-12-21',
        title: 'My week',
        days: [{ date: '2026-12-21', label: 'Squat', done: true }],
      },
    }
    const state = sanitizeRelay(raw)
    expect(state.members).toHaveLength(MAX_CREW)
    expect(state.members[0]).toMatchObject({ sessionsTarget: 7, kmTarget: 300, color: 5 })
    expect(state.targets).toEqual({ sessions: 200, km: 2000 })
    expect(state.batonHolder).toBe('crew_1')
    expect(state.passes).toHaveLength(1)
    expect(Object.keys(state.cheers)).toEqual(['crew_1'])
    expect(state.sharedTemplate?.days).toEqual([{ date: '2026-12-21', label: 'Squat', done: true }])

    const empty = sanitizeRelay(null)
    expect(empty).toMatchObject({ joined: false, goal: 'sessions', members: [], batonHolder: 'me' })
    expect(empty).not.toBe(EMPTY_RELAY)
  })

  it('drops invalid dates, lengths and rows in sanitized relay state', () => {
    const state = sanitizeRelay({
      members: [
        {
          ...member(),
          id: `crew_${'x'.repeat(100)}`,
          name: 'A'.repeat(80),
          role: 'B'.repeat(80),
          joinedOn: '2026-02-30',
          doneDates: ['2026-12-22', '2026-02-30', 'not-a-date', '2026-12-24'],
        },
      ],
      passes: [
        { date: '2026-12-22', from: 'me', to: 'crew_1' },
        { date: '2026-13-01', from: 'me', to: 'crew_1' },
        { date: '2026-12-23', from: '', to: 'crew_1' },
        { date: '2026-12-24', from: 'me', to: 7 },
        { date: '2026-12-25', from: `crew_${'y'.repeat(100)}`, to: 'me' },
      ],
      cheers: {
        [`crew_${'x'.repeat(59)}`]: { count: 2, weekStart: '2026-12-21' },
      },
      sharedTemplate: {
        createdAt: '2026-12-25T08:00:00.000Z',
        weekStart: '2026-12-21',
        title: 'T'.repeat(120),
        days: [
          { date: '2026-12-21', label: 'Squat', done: true },
          { date: '2026-02-30', label: 'Bad', done: false },
          { date: '2026-12-22', label: 'L'.repeat(120), done: false },
        ],
      },
    })
    expect(state.members).toHaveLength(1)
    expect(state.members[0].id).toHaveLength(64)
    expect(state.members[0].name).toHaveLength(40)
    expect(state.members[0].role).toHaveLength(40)
    expect(state.members[0].joinedOn).toBe('')
    expect(state.members[0].doneDates).toEqual(['2026-12-22', '2026-12-24'])
    expect(state.passes).toEqual([
      { date: '2026-12-22', from: 'me', to: 'crew_1' },
      { date: '2026-12-25', from: `crew_${'y'.repeat(59)}`, to: 'me' },
    ])
    expect(state.cheers[state.members[0].id]).toEqual({ count: 2, weekStart: '2026-12-21' })
    expect(state.sharedTemplate?.title).toHaveLength(80)
    expect(state.sharedTemplate?.days).toEqual([
      { date: '2026-12-21', label: 'Squat', done: true },
      { date: '2026-12-22', label: 'L'.repeat(80), done: false },
    ])

    expect(sanitizeRelay({
      members: [member()],
      sharedTemplate: { createdAt: 'not-a-date', weekStart: '2026-12-21', days: [] },
    }).sharedTemplate).toBeNull()
    expect(sanitizeRelay({
      members: [member()],
      sharedTemplate: { createdAt: '2026-12-25T08:00:00.000Z', weekStart: '2026-02-30', days: [] },
    }).sharedTemplate).toBeNull()
  })

  it('round-trips per user through localStorage without leaking across accounts', () => {
    const state: RelayState = { ...EMPTY_RELAY, joined: true, members: [member()] }
    saveRelay('user-a', state)
    expect(loadRelay('user-a').members).toEqual([member()])
    expect(loadRelay('user-b').members).toEqual([])
    expect(relayKey('user-a')).toBe('trakio:relay:v1:user-a')
    expect(JSON.parse(storage.getItem('trakio:relay:v1:user-a') ?? '{}').joined).toBe(true)
  })

  it('counts done days, estimates crew km, and resets weekly cheers by week', () => {
    const dates = weekDates('2026-12-21')
    expect(dates).toHaveLength(7)
    const crew = [member(), member({ id: 'crew_2', sessionsTarget: 5, kmTarget: 50, doneDates: ['2026-12-25'] })]
    expect(memberWeekDone(crew[0], dates)).toBe(2)
    expect(crewWeekSessions(crew, dates)).toBe(3)
    // 40 / 4 = 10 per done day → 20; 50 / 5 = 10 → 10.
    expect(crewWeekKm(crew, dates)).toBe(30)
    expect(crewName(crew, 'crew_2')).toBe('Priya')
    expect(crewName(crew, 'me')).toBe('You')
    expect(crewName(crew, 'missing')).toBe('You')
    expect(newMemberId()).toMatch(/^crew_/)

    const state: RelayState = {
      ...EMPTY_RELAY,
      cheers: { crew_1: { count: 2, weekStart: '2026-12-21' } },
    }
    expect(cheerCount(state, 'crew_1', '2026-12-21')).toBe(2)
    expect(cheerCount(state, 'crew_1', '2026-12-28')).toBe(0)
  })

  it('builds a copyable local week snapshot and labels it as hand-shared', () => {
    const plan = {
      dayFor: (date: string) => ({
        date,
        weekday: 'Monday',
        slots: date === '2026-12-21'
          ? [{ done: true, exercise: { name: 'Squat' } }, { done: false, exercise: { name: 'Bench' } }]
          : [],
        complete: false,
      }),
    } as unknown as Pick<WeekPlan, 'dayFor'>
    const dates = weekDates('2026-12-21')
    const template = buildSharedTemplate(
      '2026-12-25',
      '2026-12-21',
      dates,
      plan,
      new Map([['2026-12-22', 1]]),
      new Set(['2026-12-23']),
    )
    expect(template.days[0]).toMatchObject({ date: '2026-12-21', label: 'Squat + Bench', done: true })
    expect(template.days[2]).toMatchObject({ date: '2026-12-23', label: 'Run logged', done: true })
    const text = sharedTemplateText(template)
    expect(text).toContain('My week')
    expect(text).toMatch(/Mon, 21 Dec: Squat \+ Bench \[done\]/)
    expect(text).toContain('nothing was sent automatically')
  })

  it('stays local-only: Relay never imports server persistence', () => {
    const sources = import.meta.glob('./*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const relayFiles = Object.entries(sources).filter(([file]) => !file.endsWith('.test.ts'))
    expect(relayFiles.length).toBeGreaterThan(0)
    for (const [file, source] of relayFiles) {
      expect(source, `${file} should not import supabase or modeState`).not.toMatch(
        /from ['"][^'"]*(?:supabase|modeState|profileMode)['"]/,
      )
    }
  })
})
