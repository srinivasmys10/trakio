import type { DayNode } from '../data'
import { pad2 } from '../format'

// ─── Deterministic caper paperwork ───────────────────────────────────────────
// Pure helpers so the case number and case report are stable for a given day
// and change only when real training data changes.

function hash(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** A readable case number for an ISO date, e.g. SC-261225-47. */
export function caseNumber(iso: string): string {
  const digits = iso.replace(/-/g, '').slice(2)
  return `SC-${digits}-${pad2((hash(iso) % 89) + 10)}`
}

export interface CaseReport {
  headline: string
  evidence: string[]
  quip: string
}

const ACTIVE_QUIPS = [
  'The tumbler clicks like a lock giving up. Keep the torch off the neighbours.',
  'Red string points to the usual suspect: turning up on a Tuesday.',
  'The photocopier hums along. Somewhere, a rubber stamp is getting nervous.',
  'No alarms tripped so far. The dials are holding their breath.',
  'Coffee is cold, dossier is warm. A fair trade for a night job.',
  'Every cracked beat is one less thing for the morning shift to ask about.',
] as const

export function buildCaseReport(day: DayNode, days: readonly DayNode[], firstName: string): CaseReport {
  const names = day.slots.map(slot => slot.exercise.name)
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  const remaining = total - done
  const closed = days.filter(item => item.complete).length
  const activeDays = days.filter(item => item.slots.length > 0).length

  let headline: string
  if (total === 0) {
    headline = `No job on the docket. The city sleeps; ${firstName} keeps watch.`
  } else if (remaining === 0) {
    headline = `JOB DONE. ${done} of ${total} exhibits secured; nothing left on the docket.`
  } else if (done === 0) {
    headline = `Briefing: ${total} beat${total === 1 ? '' : 's'} on the docket${names[0] ? `, beginning with “${names[0]}”` : ''}.`
  } else {
    headline = `In progress: ${done} of ${total} secured; ${remaining} still at large.`
  }

  const evidence: string[] = []
  if (names[0]) {
    evidence.push(`EXHIBIT A — “${names[0]}” ${day.slots[0]?.done ? '(secured)' : '(at large)'}`)
  } else {
    evidence.push('EXHIBIT A — No physical evidence recovered.')
  }
  if (names[1]) {
    evidence.push(`EXHIBIT B — “${names[1]}” ${day.slots[1]?.done ? '(secured)' : '(at large)'}`)
  } else if (names[0]) {
    evidence.push(`EXHIBIT B — ${remaining === 0 ? 'No remaining exhibits' : `${remaining} exhibit${remaining === 1 ? '' : 's'} unaccounted for`}.`)
  } else {
    evidence.push('EXHIBIT B — Desk lamp and a cold cup of coffee.')
  }
  evidence.push(`THE WALL — ${closed} of ${activeDays} opened folder${activeDays === 1 ? '' : 's'} closed this week.`)
  evidence.push(`SUBJECT — ${firstName}, seen leaving the scene${total > 0 && remaining === 0 ? ' with everything on the list' : '.'}`)

  const quip = total === 0
    ? 'Quiet night. The dials stay cold and the red string stays on the pinboard.'
    : ACTIVE_QUIPS[hash(`${names.join('|')}|${done}|${total}|${closed}`) % ACTIVE_QUIPS.length]

  return { headline, evidence, quip }
}
