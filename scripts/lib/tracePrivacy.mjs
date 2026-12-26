// ─── Field-trace anonymiser (PLAN M6 T8; no dependencies) ────────────────────
// Makes a diagnostics trace safe to commit as a fixture without changing what
// the engine measures:
//  • every longitude is shifted by one offset. Great-circle distances depend
//    only on latitudes and longitude differences, so distance, pace, splits,
//    accuracy and jump checks are exactly the same, but the route lands
//    somewhere else on Earth;
//  • wall-clock times move to 1 Jan 2000 (session times, t_ms, are unchanged);
//  • the session id and device-identifying header fields are dropped, and only
//    the fields the spike parser needs are kept on each row.
// Optionally (--trim-m) fixes within N metres of the start and finish are
// dropped as well; that changes the distance, so such traces can't be used
// for distance targets. Non-fix rows outside the remaining time window are
// dropped too so they don't reveal the trimmed endpoints.

const WALL_BASE = Date.UTC(2000, 0, 1)

const SAFE_HEADER_FIELDS = ['type', 'platform', 'provider', 'mode', 'version', 'spike']
const SAFE_FIX_FIELDS = [
  'type', 't_ms', 'lat', 'lon', 'wall', 'acc', 'speed', 'speedAcc', 'bearing',
  'alt', 'altEllipsoid', 'vAcc', 'mock', 'provider',
]
const SAFE_BARO_FIELDS = ['type', 't_ms', 'hPa', 'wall']
const SAFE_EVENT_FIELDS = ['type', 't_ms', 'name']

function pickFields(source, fields) {
  const out = {}
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) out[field] = source[field]
  }
  return out
}

function haversineM(aLat, aLon, bLat, bLon) {
  const R = 6371008.8
  const r = Math.PI / 180
  const dLat = (bLat - aLat) * r
  const dLon = (bLon - aLon) * r
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

function isValidFixRow(row) {
  return row.type === 'fix'
    && Number.isFinite(row.lat) && Number.isFinite(row.lon)
    && row.lat >= -90 && row.lat <= 90
    && row.lon >= -180 && row.lon <= 180
}

function anonymisedMeta(offset, trimM) {
  return {
    lonOffsetDeg: Math.round(offset * 1e6) / 1e6,
    trimM,
    wallBase: new Date(WALL_BASE).toISOString(),
  }
}

/**
 * A longitude offset that moves the route's centre to `target` (−150…150°)
 * without the route crossing the antimeridian. `random` returns [0, 1).
 */
export function chooseLonOffset(minLon, maxLon, random = Math.random) {
  if (!Number.isFinite(minLon) || !Number.isFinite(maxLon)) {
    throw new Error('longitude bounds must be finite numbers')
  }
  if (minLon < -180 || maxLon > 180) {
    throw new Error('longitude bounds must be within -180..180')
  }
  const span = maxLon - minLon
  if (!(span >= 0) || span > 300) throw new Error('route spans too much longitude to shift safely')
  if (typeof random !== 'function') throw new Error('random must be a function')
  const r = random()
  if (!Number.isFinite(r) || r < 0 || r >= 1) {
    throw new RangeError('random() must return a number in [0, 1)')
  }
  const centre = (minLon + maxLon) / 2
  const half = span / 2
  // Keep the shifted route's full span inside −179…179 so it never crosses
  // the antimeridian.
  const lo = -179 + half
  const hi = 179 - half
  let target = Math.min(hi, Math.max(lo, -150 + r * 300))
  // Always move it at least 20° from the original centre when a valid target
  // exists (the feasible interval is at least 58° wide for span ≤ 300).
  if (Math.abs(target - centre) < 20) {
    const away = target >= centre ? 1 : -1
    const preferred = centre + away * 20
    const other = centre - away * 20
    if (preferred >= lo && preferred <= hi) target = preferred
    else if (other >= lo && other <= hi) target = other
    else target = Math.abs(hi - centre) >= Math.abs(lo - centre) ? hi : lo
  }
  return target - centre
}

/**
 * @param {string} text spike JSONL
 * @param {{ lonOffsetDeg?: number, trimM?: number, random?: () => number }} [options]
 */
export function anonymiseTrace(text, options = {}) {
  const rows = []
  let bad = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) rows.push(parsed)
      else bad++
    } catch {
      bad++
    }
  }

  const fixes = []
  for (const row of rows) {
    if (row.type !== 'fix') continue
    if (!isValidFixRow(row)) {
      bad++
      continue
    }
    fixes.push(row)
  }
  if (fixes.length === 0) throw new Error('no fixes in this trace')

  let minLon = Infinity
  let maxLon = -Infinity
  for (const fix of fixes) {
    if (fix.lon < minLon) minLon = fix.lon
    if (fix.lon > maxLon) maxLon = fix.lon
  }
  let offset
  if (options.lonOffsetDeg === undefined) {
    offset = chooseLonOffset(minLon, maxLon, options.random)
  } else {
    if (typeof options.lonOffsetDeg !== 'number' || !Number.isFinite(options.lonOffsetDeg)) {
      throw new Error('lonOffsetDeg must be a finite number')
    }
    offset = options.lonOffsetDeg
  }

  const trimM = options.trimM ?? 0
  if (typeof trimM !== 'number' || !Number.isFinite(trimM) || trimM < 0) {
    throw new Error('trimM must be a non-negative finite number')
  }

  let firstWall = null
  for (const row of rows) {
    if (row.type === 'fix' && !isValidFixRow(row)) continue
    if (Number.isFinite(row.wall) && (firstWall === null || row.wall < firstWall)) firstWall = row.wall
  }

  const first = fixes[0]
  const last = fixes[fixes.length - 1]
  const isTrimmed = (fix) => trimM > 0
    && (haversineM(fix.lat, fix.lon, first.lat, first.lon) < trimM
      || haversineM(fix.lat, fix.lon, last.lat, last.lon) < trimM)

  let trimWindow = null
  if (trimM > 0) {
    let keptMin = Infinity
    let keptMax = -Infinity
    for (const fix of fixes) {
      if (isTrimmed(fix)) continue
      if (Number.isFinite(fix.t_ms)) {
        if (fix.t_ms < keptMin) keptMin = fix.t_ms
        if (fix.t_ms > keptMax) keptMax = fix.t_ms
      }
    }
    if (keptMin <= keptMax) trimWindow = { min: keptMin, max: keptMax }
  }

  const out = []
  let dropped = 0
  let wroteHeader = false
  for (const row of rows) {
    if (row.type === 'header') {
      if (wroteHeader) continue
      wroteHeader = true
      const header = pickFields(row, SAFE_HEADER_FIELDS)
      if (Number.isFinite(row.startedAtWall) && firstWall !== null) {
        header.startedAtWall = WALL_BASE + (row.startedAtWall - firstWall)
      }
      header.anonymised = anonymisedMeta(offset, trimM)
      out.push(JSON.stringify(header))
      continue
    }
    if (row.type === 'fix') {
      if (!isValidFixRow(row) || isTrimmed(row)) {
        if (isValidFixRow(row)) dropped++
        continue
      }
      const fix = pickFields(row, SAFE_FIX_FIELDS)
      if (Number.isFinite(fix.wall) && firstWall !== null) fix.wall = WALL_BASE + (fix.wall - firstWall)
      fix.lon = Math.round((row.lon + offset) * 1e7) / 1e7
      out.push(JSON.stringify(fix))
      continue
    }
    if (row.type === 'baro') {
      if (trimM > 0) {
        if (!trimWindow || !Number.isFinite(row.t_ms)
          || row.t_ms < trimWindow.min || row.t_ms > trimWindow.max) continue
      }
      const baro = pickFields(row, SAFE_BARO_FIELDS)
      if (Number.isFinite(baro.wall) && firstWall !== null) baro.wall = WALL_BASE + (baro.wall - firstWall)
      out.push(JSON.stringify(baro))
      continue
    }
    if (row.type === 'event') {
      let t = row.t_ms
      if (trimM > 0) {
        if (!trimWindow || !Number.isFinite(t)) continue
        if (t < trimWindow.min) continue
        if (t > trimWindow.max) {
          if (row.name !== 'stop') continue
          t = trimWindow.max
        }
      }
      const event = pickFields(row, SAFE_EVENT_FIELDS)
      if (t !== row.t_ms) event.t_ms = t
      out.push(JSON.stringify(event))
      continue
    }
    // Unknown row types are dropped: they may carry device or location data
    // that this script does not know how to anonymise.
  }
  if (!wroteHeader) {
    out.unshift(JSON.stringify({ type: 'header', anonymised: anonymisedMeta(offset, trimM) }))
  }
  return {
    text: out.join('\n') + '\n',
    stats: { fixes: fixes.length - dropped, dropped, badLines: bad, lonOffsetDeg: offset },
  }
}
