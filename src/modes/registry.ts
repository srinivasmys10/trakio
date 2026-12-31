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
  {
    id: 'camp', label: 'Camp Eight', short: 'Camp Eight', icon: '🏔',
    tagline: 'Your week is a mountain. Every rep earns altitude; rest days are snowfields.',
    base: '/camp',
    segments: { today: '', week: 'ascent', library: 'outfitter', running: 'valley' },
    sectionLabels: { today: 'Base Camp', week: 'The Ascent', library: 'The Outfitter', running: 'The Valley' },
  },
  {
    id: 'score', label: 'The Score', short: 'The Score', icon: '🕵',
    tagline: 'A nocturnal caper dossier: case the week, crack the vault, log the getaway.',
    base: '/score',
    segments: { today: '', week: 'wall', library: 'fence', running: 'getaway' },
    sectionLabels: { today: 'Tonight’s Job', week: 'The Wall', library: 'The Fence', running: 'Getaway' },
  },
  {
    id: 'matchday', label: 'Matchday', short: 'Matchday', icon: '⚽',
    tagline: 'Your week is a season. Today’s exercises take the pitch.',
    base: '/matchday',
    segments: { today: '', week: 'fixtures', library: 'transfers', running: 'commentary' },
    sectionLabels: { today: 'Matchday', week: 'Fixtures', library: 'Transfer Room', running: 'Commentary' },
  },
  {
    id: 'tminus', label: 'T-Minus', short: 'T-Minus', icon: '🚀',
    tagline: 'A mission control checklist counting down to launch.',
    base: '/tminus',
    segments: { today: '', week: 'flightplan', library: 'systems', running: 'telemetry' },
    sectionLabels: { today: 'Go / No-Go', week: 'Flight Plan', library: 'Systems', running: 'Telemetry' },
  },
  {
    id: 'cadence', label: 'Cadence', short: 'Cadence', icon: '🎼',
    tagline: 'A silent graphic score that plays your training week.',
    base: '/cadence',
    segments: { today: '', week: 'score', library: 'motifs', running: 'movement' },
    sectionLabels: { today: 'First Bar', week: 'The Score', library: 'Motif Index', running: 'Long Movement' },
  },
  {
    id: 'allotment', label: 'Allotment', short: 'Allotment', icon: '🌱',
    tagline: 'Seven garden beds that grow from what you actually do.',
    base: '/allotment',
    segments: { today: '', week: 'plots', library: 'seeds', running: 'watercourse' },
    sectionLabels: { today: 'Today’s Bed', week: 'The Plots', library: 'Seed Library', running: 'Watercourse' },
  },
  {
    id: 'loom', label: 'Loom', short: 'Loom', icon: '🧵',
    tagline: 'A woven cloth that records the week, thread by thread.',
    base: '/loom',
    segments: { today: '', week: 'cloth', library: 'threads', running: 'runner' },
    sectionLabels: { today: 'On the Loom', week: 'The Cloth', library: 'Thread Cabinet', running: 'The Runner' },
  },
  {
    id: 'microclimate', label: 'Microclimate', short: 'Microclimate', icon: '🌦',
    tagline: 'Training read as seven days of generated weather.',
    base: '/microclimate',
    segments: { today: '', week: 'forecast', library: 'guide', running: 'track' },
    sectionLabels: { today: 'Now', week: 'Forecast', library: 'Field Guide', running: 'Weather Track' },
  },
  {
    id: 'gauge', label: 'Gauge', short: 'Gauge', icon: '🧭',
    tagline: 'Spend only the recovery you actually have.',
    base: '/gauge',
    segments: { today: '', week: 'load', library: 'recovery', running: 'stress' },
    sectionLabels: { today: 'Readiness', week: 'Load Ledger', library: 'Recovery Shelf', running: 'Run Stress' },
  },
  {
    id: 'fieldlab', label: 'Field Lab', short: 'Field Lab', icon: '🧪',
    tagline: 'Test it on yourself. Keep what works.',
    base: '/fieldlab',
    segments: { today: '', week: 'protocol', library: 'armory', running: 'trials' },
    sectionLabels: { today: 'Experiment', week: 'Protocol', library: 'Armory', running: 'Trials' },
  },
  {
    id: 'relay', label: 'Relay', short: 'Relay', icon: '🤝',
    tagline: 'A local baton board for your real crew — tracked by hand, no sync.',
    base: '/relay',
    segments: { today: '', week: 'board', library: 'picks', running: 'longrun' },
    sectionLabels: { today: 'Baton', week: 'Crew Board', library: 'Crew Picks', running: 'Long Run' },
  },
  {
    id: 'longgame', label: 'Long Game', short: 'Long Game', icon: '🗺',
    tagline: 'Every session on one timeline, from base to race day.',
    base: '/longgame',
    segments: { today: '', week: 'timeline', library: 'due', running: 'campaign' },
    sectionLabels: { today: 'Now', week: 'Timeline', library: 'Due Again', running: 'Campaign' },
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
    // The strength hub tab is the single-app destination for /strength, which
    // stays in the standard shell regardless of a saved preferred mode.
    if (tab === 'strength') return null
    return modePath(id, 'today')
  }
  if (pathname === '/running' || pathname.startsWith('/running/') || pathname === '/marathon' || pathname.startsWith('/marathon/')) {
    return modePath(id, 'running')
  }
  return null
}
