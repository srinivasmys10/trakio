// ─── Minimal XML reading and writing for GPX and TCX (pure) ──────────────────
// A small, strict-enough parser that runs the same in browsers, WebViews and
// Node tests (no DOMParser). It builds a tree of elements keyed by local name
// (namespace prefixes dropped: `gpxtpx:hr` → `hr`), decodes entities and
// CDATA, skips comments, processing instructions and the DOCTYPE, and throws
// XmlError on malformed input. It does not expand external or custom entities.

export interface XmlElement {
  name: string
  attrs: Record<string, string>
  children: XmlElement[]
  text: string
}

export class XmlError extends Error {
  name = 'XmlError'
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED[body] ?? match
  })
}

function localName(qname: string): string {
  const i = qname.indexOf(':')
  return i === -1 ? qname : qname.slice(i + 1)
}

const MAX_DEPTH = 64

export function parseXml(source: string): XmlElement {
  const src = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source
  const root: XmlElement = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: { el: XmlElement; qname: string }[] = [{ el: root, qname: '' }]
  let i = 0
  const n = src.length
  while (i < n) {
    const lt = src.indexOf('<', i)
    const textEnd = lt === -1 ? n : lt
    if (textEnd > i) {
      const top = stack[stack.length - 1].el
      if (stack.length > 1) top.text += decodeEntities(src.slice(i, textEnd))
      else if (src.slice(i, textEnd).trim()) throw new XmlError('Text outside the root element.')
    }
    if (lt === -1) break
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4)
      if (end === -1) throw new XmlError('Unclosed comment.')
      i = end + 3
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9)
      if (end === -1) throw new XmlError('Unclosed CDATA section.')
      if (stack.length > 1) stack[stack.length - 1].el.text += src.slice(lt + 9, end)
      i = end + 3
    } else if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2)
      if (end === -1) throw new XmlError('Unclosed processing instruction.')
      i = end + 2
    } else if (src.startsWith('<!', lt)) {
      // DOCTYPE (with an optional internal subset in brackets).
      let j = lt + 2
      let bracket = 0
      while (j < n && !(src[j] === '>' && bracket === 0)) {
        if (src[j] === '[') bracket++
        else if (src[j] === ']') bracket--
        j++
      }
      if (j >= n) throw new XmlError('Unclosed declaration.')
      i = j + 1
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt + 2)
      if (end === -1) throw new XmlError('Unclosed end tag.')
      const qname = src.slice(lt + 2, end).trim()
      const top = stack.pop()
      if (!top || stack.length === 0 || top.qname !== qname) throw new XmlError(`Unexpected </${qname}>.`)
      i = end + 1
    } else {
      // Start tag: name, attributes, optional self-close.
      let j = lt + 1
      while (j < n && !/[\s/>]/.test(src[j])) j++
      const qname = src.slice(lt + 1, j)
      if (!qname) throw new XmlError('Empty tag name.')
      const attrs: Record<string, string> = {}
      let selfClosing = false
      for (;;) {
        while (j < n && /\s/.test(src[j])) j++
        if (j >= n) throw new XmlError(`Unclosed <${qname}>.`)
        if (src[j] === '>') { j++; break }
        if (src[j] === '/' && src[j + 1] === '>') { selfClosing = true; j += 2; break }
        const eq = src.indexOf('=', j)
        if (eq === -1) throw new XmlError(`Bad attribute in <${qname}>.`)
        const attrName = src.slice(j, eq).trim()
        let k = eq + 1
        while (k < n && /\s/.test(src[k])) k++
        const quote = src[k]
        if (quote !== '"' && quote !== "'") throw new XmlError(`Unquoted attribute in <${qname}>.`)
        const close = src.indexOf(quote, k + 1)
        if (close === -1) throw new XmlError(`Unclosed attribute in <${qname}>.`)
        attrs[localName(attrName)] = decodeEntities(src.slice(k + 1, close))
        j = close + 1
      }
      const el: XmlElement = { name: localName(qname), attrs, children: [], text: '' }
      const parent = stack[stack.length - 1].el
      if (parent === root && root.children.length > 0) throw new XmlError('More than one root element.')
      parent.children.push(el)
      if (!selfClosing) {
        if (stack.length > MAX_DEPTH) throw new XmlError('The file is nested too deeply.')
        stack.push({ el, qname })
      }
      i = j
    }
  }
  if (stack.length > 1) throw new XmlError(`Unclosed <${stack[stack.length - 1].qname}>.`)
  const top = root.children[0]
  if (!top) throw new XmlError('The file has no XML content.')
  return top
}

export function child(el: XmlElement | null | undefined, name: string): XmlElement | null {
  return el?.children.find(c => c.name === name) ?? null
}

export function children(el: XmlElement | null | undefined, name: string): XmlElement[] {
  return el ? el.children.filter(c => c.name === name) : []
}

/** First descendant with this local name (depth-first), or null. */
export function find(el: XmlElement | null | undefined, name: string): XmlElement | null {
  if (!el) return null
  const stack = [...el.children].reverse()
  while (stack.length) {
    const next = stack.pop()
    if (!next) break
    if (next.name === name) return next
    for (let k = next.children.length - 1; k >= 0; k--) stack.push(next.children[k])
  }
  return null
}

export function textOf(el: XmlElement | null | undefined, name?: string): string | null {
  const target = name === undefined ? el : child(el, name)
  const t = target?.text.trim()
  return t ? t : null
}

export function numberOf(el: XmlElement | null | undefined, name?: string): number | null {
  const t = textOf(el, name)
  if (t === null) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

// ─── Writing ──────────────────────────────────────────────────────────────────

/** Escapes text and attribute values, dropping characters XML 1.0 forbids. */
export function esc(value: string): string {
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** A finite number with at most `digits` decimals and no trailing zeros, or null. */
export function num(value: number | null | undefined, digits: number): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null
  const fixed = value.toFixed(digits)
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed
}
