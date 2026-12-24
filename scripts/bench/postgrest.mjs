// Minimal PostgREST query handling for the benchmark's fake Supabase.
// Supports the filters, ordering and paging the app sends: eq, neq, gt, gte,
// lt, lte, is, in (optionally negated with not.), order, limit and offset.

const WEEKDAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

function parseList(value) {
  const inner = value.replace(/^\(/, '').replace(/\)$/, '')
  if (!inner) return []
  return inner.split(',').map(item => item.trim().replace(/^"(.*)"$/, '$1'))
}

function compare(a, b, column) {
  if (column === 'weekday') return WEEKDAY_ORDER.indexOf(String(a)) - WEEKDAY_ORDER.indexOf(String(b))
  if (a === b) return 0
  if (a === null || a === undefined) return 1
  if (b === null || b === undefined) return -1
  const na = Number(a)
  const nb = Number(b)
  if (typeof a === 'number' || (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb) && !/-/.test(String(a)))) {
    return na - nb
  }
  return String(a) < String(b) ? -1 : 1
}

const OPS = {
  eq: (a, b) => a !== null && a !== undefined && String(a) === b,
  neq: (a, b) => a === null || a === undefined || String(a) !== b,
  gt: (a, b, c) => a !== null && a !== undefined && compare(a, b, c) > 0,
  gte: (a, b, c) => a !== null && a !== undefined && compare(a, b, c) >= 0,
  lt: (a, b, c) => a !== null && a !== undefined && compare(a, b, c) < 0,
  lte: (a, b, c) => a !== null && a !== undefined && compare(a, b, c) <= 0,
  is: (a, b) => (b === 'null' ? a === null || a === undefined : b === 'true' ? a === true : b === 'false' ? a === false : false),
  in: (a, b) => a !== null && a !== undefined && parseList(b).includes(String(a)),
}

export function parseFilters(params) {
  const filters = []
  for (const [column, raw] of params) {
    if (RESERVED.has(column)) continue
    const match = /^(not\.)?(eq|neq|gt|gte|lt|lte|is|in)\.([\s\S]*)$/.exec(raw)
    if (!match) continue
    filters.push({ column, negate: Boolean(match[1]), op: match[2], value: match[3] })
  }
  return filters
}

export function matches(row, filters) {
  return filters.every(f => {
    const ok = OPS[f.op](row[f.column], f.value, f.column)
    return f.negate ? !ok : ok
  })
}

function parseOrder(value) {
  if (!value) return []
  return value.split(',').filter(Boolean).map(part => {
    const [column, ...mods] = part.split('.')
    return { column, desc: mods.includes('desc'), nullsFirst: mods.includes('nullsfirst') }
  })
}

/** Filters, orders and pages `rows` like PostgREST would for `params` (URLSearchParams). */
export function applyQuery(rows, params) {
  const filters = parseFilters(params)
  let out = rows.filter(row => matches(row, filters))
  const order = parseOrder(params.get('order'))
  if (order.length) {
    out = out
      .map((row, index) => ({ row, index }))
      .sort((x, y) => {
        for (const o of order) {
          const c = compare(x.row[o.column], y.row[o.column], o.column)
          if (c !== 0) return o.desc ? -c : c
        }
        return x.index - y.index
      })
      .map(item => item.row)
  }
  const offset = Number(params.get('offset') ?? 0) || 0
  const limitRaw = params.get('limit')
  const limit = limitRaw === null ? Infinity : Number(limitRaw)
  return out.slice(offset, offset + limit)
}
