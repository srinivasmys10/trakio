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
    // The copy lives in localStorage and is therefore untrusted input. Parse it
    // into an inert template, strip active content and unsafe attributes, then
    // mount only the sanitized nodes (never assigned through innerHTML).
    var tpl = d.createElement('template')
    if (!tpl || !tpl.content) return
    tpl.innerHTML = s.html
    var blocked = /^(script|iframe|frame|frameset|object|embed|applet|link|meta|base|form|style|template|noscript|foreignobject|animate|animatetransform|animatemotion|set|math|audio|video|source|track|canvas|use)$/i
    var allowed = /^(div|section|main|header|footer|nav|aside|article|h1|h2|h3|h4|h5|h6|p|span|button|label|input|select|option|textarea|ul|ol|li|a|img|svg|g|path|circle|rect|line|polyline|polygon|title|br|hr|strong|em|small|time|details|summary|table|thead|tbody|tr|th|td|dl|dt|dd)$/i
    var nodes = tpl.content.querySelectorAll('*')
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i]
      var tag = String(el.tagName || '').toLowerCase()
      if (!allowed.test(tag) || blocked.test(tag)) {
        if (el.parentNode) el.parentNode.removeChild(el)
        continue
      }
      var attrs = Array.prototype.slice.call(el.attributes || [])
      for (var j = 0; j < attrs.length; j++) {
        var attr = attrs[j]
        var name = String(attr.name || '').toLowerCase()
        var value = String(attr.value || '')
        var lower = value.replace(/[\\u0000-\\u0020]+/g, '').toLowerCase()
        var drop =
          name.indexOf('on') === 0 ||
          name === 'srcdoc' || name === 'formaction' || name === 'action' || name === 'srcset' ||
          name === 'background' || name === 'poster' || name === 'xmlns' || name === 'xlink:href' ||
          name === 'href' && !/^(#|\\/(?!\\/)|https?:\\/\\/)/i.test(value.trim()) ||
          name === 'src' && !/^(\\/(?!\\/)|https?:\\/\\/)/i.test(value.trim()) ||
          lower.indexOf('javascript:') >= 0 || lower.indexOf('vbscript:') >= 0 ||
          lower.indexOf('data:text/html') >= 0 ||
          name === 'style' && /(url\\s*\\(|expression\\s*\\(|@import|javascript:)/i.test(value)
        if (drop) el.removeAttribute(attr.name)
      }
    }
    var wrap = d.createElement('div')
    wrap.setAttribute('data-snapshot', '')
    wrap.setAttribute('inert', '')
    wrap.setAttribute('aria-busy', 'true')
    wrap.appendChild(tpl.content.cloneNode(true))
    root.textContent = ''
    root.appendChild(wrap)
  } catch (e) { /* never block the app */ }
})(window, document)`
