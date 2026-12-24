import { getStoredSessionUser } from './auth'
import { localISO, mondayOf, parseISO } from './dates'
import { LS_KEYS, readString, writeString } from './localStore'

// ─── Saved last-screen snapshot ───────────────────────────────────────────────
// After the planner renders, a copy of its HTML is saved for this user and
// day. On the next visit, an inline script in index.html (snapshotBoot.ts)
// paints that copy before any JavaScript loads, then React replaces it. The
// copy is inert, so for that moment taps do nothing.
//
// Turn it off on a device with localStorage.trakio_snapshot_off = '1'.

export const SNAPSHOT_VERSION = 1
/** Larger copies are not saved (the planner is about 20–40 kB). */
export const MAX_SNAPSHOT_CHARS = 300_000
/** With a snapshot on screen, wait this long for the week's data before mounting, so React does not swap it for a loading state. */
export const SNAPSHOT_MOUNT_BUDGET_MS = 1500
const SAVE_DELAY_MS = 1000

/** Overlays and short-lived UI that should not come back on the next visit. */
export const TRANSIENT_SELECTORS = [
  'dialog', '[role="dialog"]', '[role="menu"]', '.toast-region', '.builder-card', '.wb',
  '.picker-card', '.day-notice', '.week-loading', '.week-error', '[data-no-snapshot]',
].join(',')

export interface StoredSnapshot {
  v: typeof SNAPSHOT_VERSION
  user: string
  day: string
  html: string
}

/** True for the planner's week view of the current week. */
export function isPlannerUrl(pathname: string, search: string, today: string): boolean {
  if (pathname !== '/' && pathname !== '/workout' && !pathname.startsWith('/workout/')) return false
  const params = new URLSearchParams(search)
  const tab = params.get('tab')
  if ((tab && tab !== 'plan') || params.has('exercise')) return false
  const week = params.get('week')
  return !week || week === localISO(mondayOf(parseISO(today)))
}

export interface SnapshotBootInput {
  disabled: boolean
  cachedMode: string | null
  snapshotRaw: string | null
  /** The stored supabase-js session JSON. */
  sessionRaw: string | null
  pathname: string
  search: string
  today: string
  nowMs: number
}

/** The HTML to paint before the app loads, or null. Mirrors SNAPSHOT_BOOT_SCRIPT. */
export function chooseSnapshot(input: SnapshotBootInput): string | null {
  if (input.disabled || input.cachedMode || !input.snapshotRaw || !input.sessionRaw) return null
  if (!isPlannerUrl(input.pathname, input.search, input.today)) return null
  try {
    const snap = JSON.parse(input.snapshotRaw) as Partial<StoredSnapshot> | null
    const session = JSON.parse(input.sessionRaw) as {
      user?: { id?: unknown }; access_token?: unknown; refresh_token?: unknown; expires_at?: unknown
    } | null
    if (!snap || snap.v !== SNAPSHOT_VERSION || typeof snap.html !== 'string' || !snap.html || snap.day !== input.today) return null
    const id = session?.user?.id
    if (typeof id !== 'string' || id !== snap.user) return null
    if (typeof session?.access_token !== 'string' || !session.access_token) return null
    if (typeof session.refresh_token !== 'string' || !session.refresh_token) return null
    if (typeof session.expires_at !== 'number' || session.expires_at * 1000 <= input.nowMs) return null
    return snap.html
  } catch {
    return null
  }
}

/** True while the saved copy (not the live app) is on screen. */
export function isShowingSnapshot(root: HTMLElement | null): boolean {
  return root?.firstElementChild?.hasAttribute('data-snapshot') === true
}

function snapshotsDisabled(): boolean {
  return readString(LS_KEYS.snapshotOff) === '1'
}

/** Saves the current planner screen, if it is the current week's plan and fully rendered. */
export function captureSnapshot(): void {
  if (snapshotsDisabled() || readString(LS_KEYS.preferredMode)) return
  const user = getStoredSessionUser()
  if (!user) return
  const today = localISO(new Date())
  if (!isPlannerUrl(window.location.pathname, window.location.search, today)) return
  const root = document.getElementById('root')
  if (!root || isShowingSnapshot(root)) return
  if (root.querySelectorAll('section.day-section').length !== 7) return
  if (root.querySelector('.week-loading, .week-error')) return

  const copy = root.cloneNode(true) as HTMLElement
  // Checkbox and radio state lives in properties, which innerHTML does not keep.
  const live = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')
  const cloned = copy.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')
  live.forEach((input, i) => { if (input.checked) cloned[i]?.setAttribute('checked', '') })
  copy.querySelectorAll(TRANSIENT_SELECTORS).forEach(el => el.remove())

  const html = copy.innerHTML
  if (!html || html.length > MAX_SNAPSHOT_CHARS) return
  const value: StoredSnapshot = { v: SNAPSHOT_VERSION, user: user.id, day: today, html }
  writeString(LS_KEYS.screenSnapshot, JSON.stringify(value))
}

let started = false

/** Keeps the snapshot up to date: shortly after the screen settles, and when the page is hidden or closed. */
export function startScreenSnapshots(): void {
  if (started || typeof document === 'undefined') return
  started = true
  const root = document.getElementById('root')
  if (!root) return
  let timer: ReturnType<typeof setTimeout> | null = null
  const save = () => {
    if (timer) { clearTimeout(timer); timer = null }
    try { captureSnapshot() } catch { /* best effort */ }
  }
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY_MS)
  }
  new MutationObserver(schedule).observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  window.addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save() })
  schedule()
}
