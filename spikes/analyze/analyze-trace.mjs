#!/usr/bin/env node
// Trakio M0 spike trace analyzer — THROWAWAY, not production code.
//
// Reads .jsonl traces written by spikes/android-gps (Android) or spikes/web-gps (browser)
// and reports fix coverage, gaps, accuracy, distance (raw and filtered), stationary drift,
// elevation, battery and clean-stop status against the PLAN.md §3.5.6 targets.
//
// Usage:
//   node spikes/analyze/analyze-trace.mjs <trace.jsonl> [more.jsonl ...]
//        [--reference-km 5.0] [--stationary] [--target android|web]
//        [--gpx out.gpx] [--json] [--row]
//
// --row prints a Markdown row for the PLAN.md §10 "Spike and validation results" table.

// ── Spike distance rules (shared verbatim by web-gps/index.html and analyze-trace.mjs) ──
// Throwaway prototype of the M1 engine. Thresholds here are starting points to tune
// from spike traces; the production values will live in src/lib/running/accuracyConstants.ts.
const SPIKE_RULES = {
  maxAcceptedAccuracyM: 30,   // PLAN §3.5.2
  maxRunSpeedMps: 12,         // reject implausible jumps
  gapMs: 10000,               // new segment after this long without an accepted fix
  movingSpeedMps: 0.7,        // GPS speed at/above this counts as moving
  derivedMovingSpeedMps: 1.2, // same, when speed must be derived from positions (web)
  derivedSpeedWindowMs: 10000,
  chordAccuracyFactor: 0.75,  // moving chord length = max(minStepM, factor × accuracy)
  minStepM: 4,                // stationary-jitter floor
  readyAccuracyM: 20,         // GPS-ready gate (3 consecutive fixes)
  smoothWindow: 3,            // causal, accuracy-weighted average of the last N accepted fixes
  elevationWindow: 10,        // samples averaged before the elevation hysteresis
  elevationHysteresisM: 3,
}

function haversineM(aLat, aLon, bLat, bLon) {
  const R = 6371008.8
  const toRad = Math.PI / 180
  const dLat = (bLat - aLat) * toRad
  const dLon = (bLon - aLon) * toRad
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Incremental distance tracker: raw (every fix) and filtered (accuracy, jump, gap, jitter rules). */
function createDistanceTracker(rules = SPIKE_RULES) {
  let prevRaw = null
  let anchor = null
  let lastAccepted = null
  let win = []
  let hist = []
  const smooth = (fix) => {
    win.push(fix)
    if (win.length > rules.smoothWindow) win.shift()
    let w = 0, lat = 0, lon = 0
    for (const p of win) {
      const a = Number.isFinite(p.acc) && p.acc > 0 ? p.acc : rules.maxAcceptedAccuracyM
      const wi = 1 / (a * a)
      w += wi; lat += p.lat * wi; lon += p.lon * wi
    }
    return { lat: lat / w, lon: lon / w, acc: fix.acc, t_ms: fix.t_ms, speed: fix.speed }
  }
  const state = { rawM: 0, filteredM: 0, accepted: 0, rejected: 0, segments: 0, mock: 0 }
  function push(fix) {
    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) {
      state.rejected++
      return 'invalid'
    }
    if (prevRaw) state.rawM += haversineM(prevRaw.lat, prevRaw.lon, fix.lat, fix.lon)
    prevRaw = fix
    if (fix.mock) { state.mock++; state.rejected++; return 'mock' }
    const acc = Number.isFinite(fix.acc) ? fix.acc : Infinity
    if (acc > rules.maxAcceptedAccuracyM) { state.rejected++; return 'accuracy' }
    if (lastAccepted && fix.t_ms <= lastAccepted.t_ms) { state.rejected++; return 'time' }
    if (lastAccepted && fix.t_ms - lastAccepted.t_ms > rules.gapMs) {
      win = []
      hist = []
      anchor = smooth(fix)
      lastAccepted = fix
      state.accepted++
      state.segments++
      return 'gap'
    }
    if (!anchor) {
      anchor = smooth(fix)
      lastAccepted = fix
      state.accepted++
      state.segments++
      return 'first'
    }
    const stepFromLast = haversineM(lastAccepted.lat, lastAccepted.lon, fix.lat, fix.lon)
    const dtS = Math.max(0.001, (fix.t_ms - lastAccepted.t_ms) / 1000)
    if (stepFromLast / dtS > rules.maxRunSpeedMps) { state.rejected++; return 'jump' }
    lastAccepted = fix
    state.accepted++
    const p = smooth(fix)
    const fromAnchor = haversineM(anchor.lat, anchor.lon, p.lat, p.lon)
    // Moving? Prefer GPS (Doppler) speed; otherwise speed of the smoothed track over ~10 s.
    hist.push(p)
    while (hist.length > 1 && p.t_ms - hist[0].t_ms > rules.derivedSpeedWindowMs) hist.shift()
    let moving
    if (Number.isFinite(fix.speed)) moving = fix.speed >= rules.movingSpeedMps
    else {
      const first = hist[0]
      const dt = (p.t_ms - first.t_ms) / 1000
      moving = dt >= 5 && haversineM(first.lat, first.lon, p.lat, p.lon) / dt >= rules.derivedMovingSpeedMps
    }
    const anchorAcc = Number.isFinite(anchor.acc) ? anchor.acc : acc
    // Moving: add distance in short chords (limits noise inflation). Stopped: add nothing unless
    // the displacement is clearly larger than both fixes' accuracy (catches very slow walking).
    const threshold = moving ? Math.max(rules.minStepM, rules.chordAccuracyFactor * acc) : Math.max(rules.minStepM, 1.5 * (anchorAcc + acc))
    if (fromAnchor >= threshold) {
      state.filteredM += fromAnchor
      anchor = p
      return 'moved'
    }
    return 'still'
  }
  return { push, state }
}

const TARGETS = {
  android: { coverage: 0.95, medianAccM: 8, distanceErrPct: 2, stationaryDriftM: 20 },
  web: { coverage: 0.95, medianAccM: 12, distanceErrPct: 3, stationaryDriftM: 30 },
}

function parseTrace(text) {
  const header = {}
  const fixes = []
  const events = []
  const baro = []
  let badLines = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    let obj
    try { obj = JSON.parse(line) } catch { badLines++; continue }
    if (obj.type === 'header') Object.assign(header, obj)
    else if (obj.type === 'fix') fixes.push(obj)
    else if (obj.type === 'baro') baro.push(obj)
    else if (obj.type === 'event') events.push(obj)
  }
  fixes.sort((a, b) => a.t_ms - b.t_ms)
  events.sort((a, b) => a.t_ms - b.t_ms)
  baro.sort((a, b) => a.t_ms - b.t_ms)
  return { header, fixes, events, baro, badLines }
}

function quantile(values, q) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** Intervals between paired events, e.g. screen_off→screen_on or hidden→visible. */
function intervals(events, startName, endName, endMs) {
  const out = []
  let open = null
  for (const e of events) {
    if (e.name === startName && open === null) open = e.t_ms
    else if (e.name === endName && open !== null) { out.push([open, e.t_ms]); open = null }
  }
  if (open !== null) out.push([open, endMs])
  return out
}

function elevationGain(samples, hysteresisM, window = 1) {
  const vals = samples.filter(Number.isFinite)
  const smoothed = vals.map((_, i) => {
    const from = Math.max(0, i - window + 1)
    let s = 0
    for (let j = from; j <= i; j++) s += vals[j]
    return s / (i - from + 1)
  })
  samples = smoothed
  let gain = 0
  let loss = 0
  let ref = null
  for (const v of samples) {
    if (!Number.isFinite(v)) continue
    if (ref === null) { ref = v; continue }
    if (v - ref >= hysteresisM) { gain += v - ref; ref = v }
    else if (ref - v >= hysteresisM) { loss += ref - v; ref = v }
  }
  return { gain, loss }
}

function analyze(trace, opts = {}) {
  const { header, fixes, events, baro } = trace
  const platform = header.platform ?? (fixes[0]?.provider === 'browser' ? 'web' : 'android')
  const target = TARGETS[opts.target ?? platform] ?? TARGETS.android
  const lastT = Math.max(0, fixes.at(-1)?.t_ms ?? 0, events.at(-1)?.t_ms ?? 0, baro.at(-1)?.t_ms ?? 0)
  const firstT = 0
  const durationS = Math.max(1, Math.round((lastT - firstT) / 1000))

  const tracker = createDistanceTracker()
  const acceptedFixes = []
  const reasons = {}
  for (const f of fixes) {
    const r = tracker.push(f)
    reasons[r] = (reasons[r] ?? 0) + 1
    if (!['invalid', 'mock', 'accuracy', 'time', 'jump'].includes(r)) acceptedFixes.push(f)
  }

  // Coverage: share of whole seconds (from the first accepted fix) that have an accepted fix.
  const startS = acceptedFixes.length ? Math.floor(acceptedFixes[0].t_ms / 1000) : 0
  const endS = Math.floor(lastT / 1000)
  const seconds = new Set(acceptedFixes.map(f => Math.floor(f.t_ms / 1000)))
  const spanS = Math.max(1, endS - startS + 1)
  const coverage = seconds.size / spanS

  // Gaps between accepted fixes longer than the gap threshold.
  const gaps = []
  for (let i = 1; i < acceptedFixes.length; i++) {
    const dt = acceptedFixes[i].t_ms - acceptedFixes[i - 1].t_ms
    if (dt > SPIKE_RULES.gapMs) gaps.push({ startMs: acceptedFixes[i - 1].t_ms, lengthS: Math.round(dt / 1000) })
  }
  gaps.sort((a, b) => b.lengthS - a.lengthS)

  const screenOff = intervals(events, 'screen_off', 'screen_on', lastT)
  const hidden = intervals(events, 'hidden', 'visible', lastT)
  const coverageIn = (ivs) => {
    let total = 0
    let hit = 0
    for (const [a, b] of ivs) {
      for (let s = Math.ceil(a / 1000); s <= Math.floor(b / 1000); s++) {
        total++
        if (seconds.has(s)) hit++
      }
    }
    return total ? { seconds: total, coverage: hit / total } : null
  }
  // Coverage over seconds outside hidden-page and screen-off periods (what the web recorder can promise).
  let visibleTotal = 0
  let visibleHit = 0
  for (let s = startS; s <= endS; s++) {
    const ms = s * 1000
    if ([...hidden, ...screenOff].some(([a, b]) => ms >= a && ms <= b)) continue
    visibleTotal++
    if (seconds.has(s)) visibleHit++
  }
  const visibleCoverage = visibleTotal ? visibleHit / visibleTotal : coverage
  const tag = (g) => {
    const inside = (ivs) => ivs.some(([a, b]) => g.startMs >= a - 2000 && g.startMs <= b)
    if (inside(hidden)) return 'page hidden'
    if (inside(screenOff)) return 'screen off'
    return 'signal/other'
  }

  const accs = fixes.map(f => f.acc).filter(Number.isFinite)
  const acceptedAccs = acceptedFixes.map(f => f.acc).filter(Number.isFinite)
  const withSpeed = fixes.filter(f => Number.isFinite(f.speed)).length

  // Stationary drift: filtered distance plus the radius of the accepted cloud.
  let maxRadiusM = 0
  if (acceptedFixes.length) {
    const lat0 = acceptedFixes.reduce((s, f) => s + f.lat, 0) / acceptedFixes.length
    const lon0 = acceptedFixes.reduce((s, f) => s + f.lon, 0) / acceptedFixes.length
    for (const f of acceptedFixes) maxRadiusM = Math.max(maxRadiusM, haversineM(lat0, lon0, f.lat, f.lon))
  }

  const gpsAlt = acceptedFixes.map(f => (Number.isFinite(f.alt) ? f.alt : f.altEllipsoid))
  const gpsElev = elevationGain(gpsAlt, SPIKE_RULES.elevationHysteresisM, SPIKE_RULES.elevationWindow)
  const baroAlt = baro.map(b => 44330 * (1 - (b.hPa / 1013.25) ** (1 / 5.255)))
  const baroElev = baro.length ? elevationGain(baroAlt, 1, 5) : null

  const battery = events.filter(e => e.name === 'battery' && Number.isFinite(e.pct))
  let batteryDropPerHour = null
  if (battery.length >= 2) {
    const dtH = (battery.at(-1).t_ms - battery[0].t_ms) / 3600000
    if (dtH > 0.05) batteryDropPerHour = (battery[0].pct - battery.at(-1).pct) / dtH
  }
  const eventCounts = {}
  for (const e of events) eventCounts[e.name] = (eventCounts[e.name] ?? 0) + 1
  const stoppedCleanly = events.some(e => e.name === 'stop')

  const distanceKm = tracker.state.filteredM / 1000
  const errPct = opts.referenceKm ? ((distanceKm - opts.referenceKm) / opts.referenceKm) * 100 : null
  const medianAcc = quantile(acceptedAccs.length ? acceptedAccs : accs, 0.5)
  const screenOffCov = coverageIn(screenOff)

  const checks = []
  if (platform === 'android') {
    if (screenOffCov) checks.push(['Fix coverage with screen off ≥ 95%', screenOffCov.coverage >= target.coverage])
    else checks.push(['Fix coverage ≥ 95% (no screen-off period recorded)', coverage >= target.coverage])
    if (header.backgroundLocationGranted !== undefined) checks.push(['Background location NOT granted', header.backgroundLocationGranted === false])
    checks.push(['No mock fixes', tracker.state.mock === 0])
  } else {
    checks.push(['Fix coverage ≥ 95% while the page was visible', visibleCoverage >= target.coverage])
    checks.push(['Hidden periods recorded as gaps (not distance)', hidden.length === 0 || gaps.some(g => tag(g) === 'page hidden')])
  }
  if (medianAcc !== null) checks.push([`Median accuracy ≤ ${target.medianAccM} m`, medianAcc <= target.medianAccM])
  if (errPct !== null) checks.push([`Distance within ±${target.distanceErrPct}% of reference`, Math.abs(errPct) <= target.distanceErrPct])
  if (opts.stationary) checks.push([`Stationary drift < ${target.stationaryDriftM} m`, tracker.state.filteredM < target.stationaryDriftM])
  checks.push(['Trace ended with a clean stop', stoppedCleanly])

  return {
    platform,
    device: header.device ?? header.ua ?? 'unknown',
    mode: header.mode ?? header.provider ?? fixes[0]?.provider ?? 'unknown',
    preciseGranted: header.preciseGranted,
    backgroundLocationGranted: header.backgroundLocationGranted,
    ignoringBatteryOptimizations: header.ignoringBatteryOptimizations,
    label: header.label ?? '',
    startWall: header.startWall ? new Date(header.startWall).toISOString() : null,
    durationS,
    fixes: fixes.length,
    accepted: acceptedFixes.length,
    rejectReasons: reasons,
    coverage,
    screenOff: screenOffCov,
    hidden: coverageIn(hidden),
    visibleCoverage,
    longestGaps: gaps.slice(0, 5).map(g => ({ atS: Math.round(g.startMs / 1000), lengthS: g.lengthS, during: tag(g) })),
    gapCount: gaps.length,
    medianAccM: medianAcc,
    p90AccM: quantile(acceptedAccs.length ? acceptedAccs : accs, 0.9),
    speedAvailablePct: fixes.length ? (withSpeed / fixes.length) * 100 : 0,
    mockFixes: tracker.state.mock,
    rawKm: tracker.state.rawM / 1000,
    filteredKm: distanceKm,
    referenceKm: opts.referenceKm ?? null,
    errorPct: errPct,
    stationaryRadiusM: maxRadiusM,
    gpsElevation: gpsElev,
    baroElevation: baroElev,
    batteryDropPerHour,
    stoppedCleanly,
    events: eventCounts,
    checks,
    acceptedFixes,
  }
}

function toGpx(result, name = 'Trakio spike') {
  const esc = (s) => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]))
  const segs = []
  let cur = []
  let prev = null
  for (const f of result.acceptedFixes) {
    if (prev && f.t_ms - prev.t_ms > SPIKE_RULES.gapMs && cur.length) { segs.push(cur); cur = [] }
    cur.push(f)
    prev = f
  }
  if (cur.length) segs.push(cur)
  const pt = (f) => {
    const ele = Number.isFinite(f.alt) ? f.alt : f.altEllipsoid
    const time = Number.isFinite(f.wall) ? `<time>${new Date(f.wall).toISOString()}</time>` : ''
    return `      <trkpt lat="${f.lat.toFixed(7)}" lon="${f.lon.toFixed(7)}">${Number.isFinite(ele) ? `<ele>${ele.toFixed(1)}</ele>` : ''}${time}</trkpt>`
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Trakio M0 spike" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>${esc(name)}</name>
${segs.map(s => `    <trkseg>\n${s.map(pt).join('\n')}\n    </trkseg>`).join('\n')}
  </trk>
</gpx>
`
}

function fmt(n, d = 1) { return n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d) }

function report(file, r) {
  const lines = []
  lines.push(`\n=== ${file}`)
  lines.push(`Platform ${r.platform} · ${r.device} · mode ${r.mode}${r.label ? ` · "${r.label}"` : ''}`)
  if (r.startWall) lines.push(`Started ${r.startWall} · duration ${Math.floor(r.durationS / 60)}m ${r.durationS % 60}s`)
  if (r.preciseGranted !== undefined) lines.push(`Precise location granted: ${r.preciseGranted} · background location granted: ${r.backgroundLocationGranted} · ignoring battery optimisation: ${r.ignoringBatteryOptimizations}`)
  lines.push(`Fixes ${r.fixes} · accepted ${r.accepted} · rejected ${JSON.stringify(r.rejectReasons)}`)
  lines.push(`Coverage ${fmt(r.coverage * 100)}% of seconds (visible/screen-on ${fmt(r.visibleCoverage * 100)}%)${r.screenOff ? ` · screen-off ${fmt(r.screenOff.coverage * 100)}% over ${r.screenOff.seconds}s` : ''}${r.hidden ? ` · page-hidden ${fmt(r.hidden.coverage * 100)}% over ${r.hidden.seconds}s` : ''}`)
  lines.push(`Gaps > ${SPIKE_RULES.gapMs / 1000}s: ${r.gapCount}${r.longestGaps.length ? ` · longest ${r.longestGaps.map(g => `${g.lengthS}s @${g.atS}s (${g.during})`).join(', ')}` : ''}`)
  lines.push(`Accuracy median ${fmt(r.medianAccM)} m · p90 ${fmt(r.p90AccM)} m · GPS speed present on ${fmt(r.speedAvailablePct, 0)}% of fixes · mock fixes ${r.mockFixes}`)
  lines.push(`Distance raw ${fmt(r.rawKm, 3)} km · filtered ${fmt(r.filteredKm, 3)} km${r.referenceKm ? ` · reference ${r.referenceKm} km · error ${fmt(r.errorPct, 2)}%` : ''}`)
  lines.push(`Stationary cloud radius ${fmt(r.stationaryRadiusM)} m`)
  lines.push(`Elevation (GPS, smoothed, ${SPIKE_RULES.elevationHysteresisM} m hysteresis) +${fmt(r.gpsElevation.gain, 0)} / -${fmt(r.gpsElevation.loss, 0)} m${r.baroElevation ? ` · barometer +${fmt(r.baroElevation.gain, 0)} / -${fmt(r.baroElevation.loss, 0)} m` : ' · no barometer data'}`)
  lines.push(`Battery drop ${fmt(r.batteryDropPerHour)} %/h · events ${JSON.stringify(r.events)}`)
  lines.push('Checks:')
  for (const [name, ok] of r.checks) lines.push(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`)
  return lines.join('\n')
}

function row(r) {
  const date = r.startWall ? r.startWall.slice(0, 10) : ''
  const dev = `${r.device} (${r.platform}, ${r.mode})`
  const ref = r.referenceKm ? `${r.referenceKm} km` : '—'
  const err = r.errorPct !== null ? `${fmt(r.errorPct, 2)}%` : '—'
  const notes = `coverage ${fmt(r.coverage * 100)}%, median acc ${fmt(r.medianAccM)} m, gaps ${r.gapCount}${r.batteryDropPerHour !== null ? `, battery ${fmt(r.batteryDropPerHour)}%/h` : ''}`
  return `| ${date} | ${dev} | ${r.label || ''} | ${ref} | ${fmt(r.filteredKm, 3)} km | ${err} | ${notes} |`
}

// ---- CLI ----
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

function main(argv) {
  const files = []
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--reference-km') opts.referenceKm = Number(argv[++i])
    else if (a === '--stationary') opts.stationary = true
    else if (a === '--target') opts.target = argv[++i]
    else if (a === '--gpx') opts.gpx = argv[++i]
    else if (a === '--json') opts.json = true
    else if (a === '--row') opts.row = true
    else if (a === '-h' || a === '--help') { console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 14).join('\n')); return 0 }
    else files.push(a)
  }
  if (files.length === 0) { console.error('Usage: node spikes/analyze/analyze-trace.mjs <trace.jsonl> [--reference-km N] [--stationary] [--target android|web] [--gpx out.gpx] [--json] [--row]'); return 2 }
  let failed = false
  for (const file of files) {
    const r = analyze(parseTrace(readFileSync(file, 'utf8')), opts)
    if (opts.gpx) writeFileSync(files.length > 1 ? opts.gpx.replace(/\.gpx$/i, `-${basename(file, '.jsonl')}.gpx`) : opts.gpx, toGpx(r, basename(file)))
    if (opts.json) { const { acceptedFixes: _omit, ...rest } = r; console.log(JSON.stringify(rest, null, 2)) }
    else console.log(report(file, r))
    if (opts.row) console.log(row(r))
    if (r.checks.some(([, ok]) => !ok)) failed = true
  }
  return failed ? 1 : 0
}

process.exitCode = main(process.argv.slice(2))
