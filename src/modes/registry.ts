import { MODE_IDS, isModeId, type ModeId } from '../lib/modeIds'

export { MODE_IDS, isModeId, type ModeId }

// ─── Mode registry ───────────────────────────────────────────────────────────
// Every mode is a separate area with its own shell and four sections that map
// onto the standard app: Today and the Week Plan (Workout), the Library and the
// Marathon plan.

export type ModeSection = 'today' | 'week' | 'library' | 'running'
export const MODE_SECTIONS: readonly ModeSection[] = ['today', 'week', 'library', 'running']

export interface ModeDef {
  id: ModeId
  label: string
  short: string
  icon: string
  tagline: string
  base: string
  segments: Record<ModeSection, string>
  sectionLabels: Record<ModeSection, string>
}

export const MODES: readonly ModeDef[] = [
  {
    id: 'arcade', label: 'Arcade Quest', short: 'Arcade', icon: '🕹',
    tagline: 'Quests, XP, badges and boss runs on your real training.',
    base: '/arcade',
    segments: { today: '', week: 'campaign', library: 'codex', running: 'runs' },
    sectionLabels: { today: 'Today', week: 'Campaign', library: 'Codex', running: 'Runs' },
  },
  {
    id: 'paper', label: 'Paper Ledger', short: 'Paper Ledger', icon: '📜',
    tagline: 'A printed training register in black ink and one vermilion accent.',
    base: '/paper',
    segments: { today: '', week: 'week', library: 'index', running: 'road' },
    sectionLabels: { today: 'Today', week: 'The Week', library: 'The Index', running: 'Road Notes' },
  },
  {
    id: 'atlas', label: 'Body Atlas', short: 'Body Atlas', icon: '🫀',
    tagline: 'An anatomical journal: every view reads from the body.',
    base: '/atlas',
    segments: { today: '', week: 'week', library: 'movements', running: 'cardio' },
    sectionLabels: { today: 'Today', week: 'Week', library: 'Movements', running: 'Cardio' },
  },
  {
    id: 'blueprint', label: 'Training Blueprint', short: 'Blueprint', icon: '📐',
    tagline: 'Drawing sheets: parts lists, title blocks and a route profile.',
    base: '/blueprint',
    segments: { today: '', week: 'arrangement', library: 'parts', running: 'route' },
    sectionLabels: { today: 'Assembly', week: 'Arrangement', library: 'Parts', running: 'Route' },
  },
  {
    id: 'kinetic', label: 'Kinetic Pop', short: 'Kinetic Pop', icon: '⚡',
    tagline: 'A loud magazine issue: dotted paper, heavy ink, acid colour blocks.',
    base: '/kinetic',
    segments: { today: '', week: 'week', library: 'library', running: 'running' },
    sectionLabels: { today: 'Today', week: 'Week', library: 'Library', running: 'Running' },
  },
]

export function getMode(id: ModeId): ModeDef {
  return MODES.find(mode => mode.id === id) ?? MODES[0]
}

export function modePath(id: ModeId, section: ModeSection): string {
  const mode = getMode(id)
  const segment = mode.segments[section]
  return segment ? `${mode.base}/${segment}` : mode.base
}

export function modeForPath(pathname: string): ModeDef | null {
  return MODES.find(mode => pathname === mode.base || pathname.startsWith(`${mode.base}/`)) ?? null
}

export function sectionForPath(mode: ModeDef, pathname: string): ModeSection {
  for (const section of MODE_SECTIONS) {
    const segment = mode.segments[section]
    if (!segment) continue
    const path = `${mode.base}/${segment}`
    if (pathname === path || pathname.startsWith(`${path}/`)) return section
  }
  return 'today'
}

/**
 * Where a standard page lands while a mode is the saved default:
 * `/` and the Overview → Today, the Week Plan → Week, the Library → Library and
 * `/running` (or the old `/marathon`) → Running. Returns null for anything else.
 */
export function modeTargetForPath(id: ModeId, pathname: string, search = ''): string | null {
  const tab = new URLSearchParams(search).get('tab')
  if (pathname === '/' || pathname === '') return modePath(id, 'today')
  if (pathname === '/workout' || pathname.startsWith('/workout/')) {
    if (tab === 'library') return modePath(id, 'library')
    if (tab === 'plan') return modePath(id, 'week')
    return modePath(id, 'today')
  }
  if (pathname === '/running' || pathname.startsWith('/running/') || pathname === '/marathon' || pathname.startsWith('/marathon/')) {
    return modePath(id, 'running')
  }
  return null
}
