import { describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'
vi.mock('./supabase', () => ({ supabase: {}, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getStoredSessionUser: () => null }))
import { SNAPSHOT_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from './snapshotBoot'
import { chooseSnapshot, isPlannerUrl } from './screenSnapshot'

const USER = '11111111-1111-4111-8111-111111111111'
const KEY = 'sb-abcd-auth-token'
const TODAY = '2026-12-24' // Thursday; Monday is 21 Dec
const NOW = new Date(2026, 11, 24, 10, 0).getTime()

function fixedDate(nowMs: number) {
  return class FixedDate extends Date {
    constructor(year?: number, month?: number, day?: number) {
      if (year === undefined) super(nowMs)
      else super(year, month ?? 0, day ?? 1)
    }
    static now(): number { return nowMs }
  }
}

interface Case {
  name: string
  store?: Record<string, string | null>
  pathname?: string
  search?: string
  nowMs?: number
  shows: boolean
}

const session = (patch: Record<string, unknown> = {}) => JSON.stringify({
  access_token: 'a', refresh_token: 'r', expires_at: NOW / 1000 + 3600, user: { id: USER }, ...patch,
})
const snapshot = (patch: Record<string, unknown> = {}) => JSON.stringify({ v: 1, user: USER, day: TODAY, html: '<main>week</main>', ...patch })
// Typed as a plain string map so cases can add or look up any key.
const BASE: Record<string, string | null> = { [KEY]: session(), trakio_screen_v1: snapshot() }

const CASES: Case[] = [
  { name: 'shows today’s snapshot for the signed-in user', shows: true },
  { name: 'shows on /workout and the plan tab', pathname: '/workout', search: '?tab=plan', shows: true },
  { name: 'shows when ?week is this Monday', search: '?week=2026-12-21', shows: true },
  { name: 'skips another week', search: '?week=2026-12-28', shows: false },
  { name: 'skips other tabs', search: '?tab=library', shows: false },
  { name: 'skips an open exercise', search: '?exercise=4', shows: false },
  { name: 'skips other pages', pathname: '/running', shows: false },
  { name: 'skips when turned off', store: { ...BASE, trakio_snapshot_off: '1' }, shows: false },
  { name: 'skips when a default mode will redirect', store: { ...BASE, trakio_mode_v1: 'arcade' }, shows: false },
  { name: 'skips a snapshot from another day', store: { ...BASE, trakio_screen_v1: snapshot({ day: '2026-12-23' }) }, shows: false },
  { name: 'skips another user’s snapshot', store: { ...BASE, trakio_screen_v1: snapshot({ user: 'someone-else' }) }, shows: false },
  { name: 'skips an expired session', store: { ...BASE, [KEY]: session({ expires_at: NOW / 1000 - 1 }) }, shows: false },
  { name: 'skips a session without tokens', store: { ...BASE, [KEY]: session({ refresh_token: '' }) }, shows: false },
  { name: 'skips when signed out', store: { trakio_screen_v1: snapshot() }, shows: false },
  { name: 'skips an unknown version', store: { ...BASE, trakio_screen_v1: snapshot({ v: 2 }) }, shows: false },
  { name: 'skips corrupt data', store: { ...BASE, trakio_screen_v1: '{nope' }, shows: false },
  { name: 'skips an empty copy', store: { ...BASE, trakio_screen_v1: snapshot({ html: '' }) }, shows: false },
  { name: 'uses the device’s local date', nowMs: new Date(2026, 11, 25, 0, 5).getTime(), shows: false },
]

function runBoot(c: Case): string {
  const store = { ...(c.store ?? BASE) }
  const keys = Object.keys(store).filter(k => store[k] !== null)
  const localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    key: (i: number) => keys[i] ?? null,
    get length() { return keys.length },
  }
  const { window: domWindow, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  const root = document.getElementById('root')!
  const window = {
    localStorage,
    location: { pathname: c.pathname ?? '/', search: c.search ?? '' },
    URLSearchParams,
    Date: fixedDate(c.nowMs ?? NOW),
  }
  new Function('window', 'document', SNAPSHOT_BOOT_SCRIPT)(window, document)
  void domWindow
  return root.innerHTML
}

function today(nowMs: number): string {
  const d = new Date(nowMs)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('snapshot boot script', () => {
  it.each(CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    const store = c.store ?? BASE
    const expected = chooseSnapshot({
      disabled: store.trakio_snapshot_off === '1',
      cachedMode: store.trakio_mode_v1 ?? null,
      snapshotRaw: store.trakio_screen_v1 ?? null,
      sessionRaw: store[KEY] ?? null,
      pathname: c.pathname ?? '/',
      search: c.search ?? '',
      today: today(c.nowMs ?? NOW),
      nowMs: c.nowMs ?? NOW,
    })
    expect(expected !== null).toBe(c.shows)
    const html = runBoot(c)
    if (expected === null) {
      expect(html).toBe('')
    } else {
      const { document } = parseHTML(`<!doctype html><html><body><div id="r">${html}</div></body></html>`)
      const wrap = document.querySelector('[data-snapshot]')
      expect(wrap?.getAttribute('inert')).toBe('')
      expect(wrap?.getAttribute('aria-busy')).toBe('true')
      expect(wrap?.innerHTML).toBe(expected)
    }
  })

  it('never throws, even without localStorage', () => {
    expect(() => new Function('window', 'document', SNAPSHOT_BOOT_SCRIPT)({}, {})).not.toThrow()
  })

  it('strips active content and unsafe attributes from a tampered snapshot', () => {
    const html = runBoot({
      name: 'tampered',
      store: {
        ...BASE,
        trakio_screen_v1: snapshot({
          html: '<main class="ok"><script>alert(1)</script><img src="x" onerror="alert(2)">'
            + '<a href="javascript:alert(3)">bad</a><a href="https://example.com">good</a>'
            + '<iframe src="https://evil.example"></iframe>'
            + '<div style="background:url(https://evil.example/track)">styled</div>'
            + '<svg viewBox="0 0 10 10"><path d="M0 0" onload="alert(4)"></path></svg></main>',
        }),
      },
      shows: true,
    })
    expect(html).toContain('<main class="ok">')
    expect(html).toContain('href="https://example.com"')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('onload')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('evil.example')
  })
})

describe('isPlannerUrl', () => {
  it('accepts the planner’s current week only', () => {
    expect(isPlannerUrl('/', '', TODAY)).toBe(true)
    expect(isPlannerUrl('/workout', '?tab=plan&week=2026-12-21', TODAY)).toBe(true)
    expect(isPlannerUrl('/workout', '?week=2026-12-14', TODAY)).toBe(false)
    expect(isPlannerUrl('/workout', '?tab=overview', TODAY)).toBe(false)
    expect(isPlannerUrl('/running', '', TODAY)).toBe(false)
  })
})

describe('theme boot script', () => {
  function runTheme(saved: string | null, systemLight: boolean) {
    const attrs: Record<string, string> = {}
    const meta: { content: string; setAttribute: (name: string, value: string) => void } = {
      content: '#000000',
      setAttribute: (_name, value) => { meta.content = value },
    }
    const window = {
      localStorage: { getItem: () => saved },
      matchMedia: () => ({ matches: systemLight }),
    }
    const document = {
      documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v } },
      querySelector: () => meta,
    }
    new Function('window', 'document', THEME_BOOT_SCRIPT)(window, document)
    return { theme: attrs['data-theme'] ?? 'dark', color: meta.content }
  }

  it('uses the saved theme, then the system setting', () => {
    expect(runTheme('light', false)).toEqual({ theme: 'light', color: '#eef0e8' })
    expect(runTheme('dark', true)).toEqual({ theme: 'dark', color: '#000000' })
    expect(runTheme(null, true)).toEqual({ theme: 'light', color: '#eef0e8' })
    expect(runTheme(null, false)).toEqual({ theme: 'dark', color: '#000000' })
  })
})
