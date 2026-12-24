// ─── Scripts inlined into index.html (see vite.config.ts) ────────────────────
// They run before any module, so they must be plain ES5-safe JavaScript with no
// imports. Keep the snapshot rules in step with `chooseSnapshot` in
// screenSnapshot.ts; snapshotBoot.test.ts runs both against the same cases.

/** Applies the saved (or system) theme before first paint, so light-theme users never see a dark flash. */
export const THEME_BOOT_SCRIPT = `(function (w, d) {
  try {
    var t = w.localStorage.getItem('run14k_theme')
    if (t !== 'light' && t !== 'dark') t = w.matchMedia && w.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    if (t === 'light') {
      d.documentElement.setAttribute('data-theme', 'light')
      var m = d.querySelector('meta[name="theme-color"]')
      if (m) m.setAttribute('content', '#eef0e8')
    }
  } catch (e) { /* the app applies the theme again on mount */ }
})(window, document)`

/**
 * Paints the planner as it looked on the last visit today, before the app's
 * JavaScript has loaded. The copy is inert (taps do nothing) until React
 * replaces it with the live screen.
 */
export const SNAPSHOT_BOOT_SCRIPT = `(function (w, d) {
  try {
    var ls = w.localStorage
    if (ls.getItem('trakio_snapshot_off') === '1' || ls.getItem('trakio_mode_v1')) return
    var raw = ls.getItem('trakio_screen_v1')
    if (!raw) return
    var key = null
    for (var i = 0; i < ls.length; i++) {
      var k = ls.key(i)
      if (k && /^sb-.+-auth-token$/.test(k)) { key = k; break }
    }
    if (!key) return
    var p = w.location.pathname
    if (p !== '/' && p !== '/workout' && p.indexOf('/workout/') !== 0) return
    var q = new w.URLSearchParams(w.location.search)
    var tab = q.get('tab')
    if ((tab && tab !== 'plan') || q.has('exercise')) return
    var now = new w.Date()
    var pad = function (n) { return (n < 10 ? '0' : '') + n }
    var iso = function (x) { return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()) }
    var today = iso(now)
    var monday = new w.Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7)
    var week = q.get('week')
    if (week && week !== iso(monday)) return
    var s = JSON.parse(raw)
    var t = JSON.parse(ls.getItem(key))
    if (!s || s.v !== 1 || typeof s.html !== 'string' || !s.html || s.day !== today) return
    var u = t && t.user
    if (!u || typeof u.id !== 'string' || u.id !== s.user) return
    if (typeof t.access_token !== 'string' || !t.access_token || typeof t.refresh_token !== 'string' || !t.refresh_token) return
    if (typeof t.expires_at !== 'number' || t.expires_at * 1000 <= w.Date.now()) return
    var root = d.getElementById('root')
    if (!root) return
    root.innerHTML = '<div data-snapshot="" inert="" aria-busy="true">' + s.html + '</div>'
  } catch (e) { /* never block the app */ }
})(window, document)`
