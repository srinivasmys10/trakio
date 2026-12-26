import { describe, expect, it } from 'vitest'
import { child, children, esc, find, num, numberOf, parseXml, textOf, XmlError } from './xml'

describe('parseXml', () => {
  it('builds a tree by local name with attributes and text', () => {
    const root = parseXml('<?xml version="1.0"?>\n<gpx xmlns:gpxtpx="x" version="1.1"><trk><name>Run &amp; done</name>'
      + '<trkseg><trkpt lat="1.5" lon=\'2\'><gpxtpx:hr>140</gpxtpx:hr></trkpt><trkpt lat="3" lon="4"/></trkseg></trk></gpx>')
    expect(root.name).toBe('gpx')
    expect(root.attrs.version).toBe('1.1')
    expect(textOf(child(root, 'trk'), 'name')).toBe('Run & done')
    const pts = children(child(child(root, 'trk'), 'trkseg'), 'trkpt')
    expect(pts.map(p => [p.attrs.lat, p.attrs.lon])).toEqual([['1.5', '2'], ['3', '4']])
    expect(numberOf(find(pts[0], 'hr'))).toBe(140)
  })

  it('handles comments, CDATA, a DOCTYPE, numeric entities and a BOM', () => {
    const root = parseXml('\uFEFF<!DOCTYPE x [<!ENTITY a "b">]><!-- hi --><x><![CDATA[<raw> & stuff]]>&#233;&#x41;</x>')
    expect(root.text).toBe('<raw> & stuffé' + 'A')
  })

  it('leaves unknown entities as written (never expands custom entities)', () => {
    expect(parseXml('<x>&custom;</x>').text).toBe('&custom;')
  })

  it.each([
    ['<a><b></a>', /Unexpected/],
    ['<a>', /Unclosed/],
    ['<a></a><b></b>', /More than one root/],
    ['text', /no XML content|outside/],
    ['<a b=c></a>', /Unquoted/],
    ['<a><!-- x </a>', /Unclosed comment/],
    ['', /no XML content/],
  ])('rejects malformed input %s', (input: string, message: RegExp) => {
    expect(() => parseXml(input)).toThrow(XmlError)
    expect(() => parseXml(input)).toThrow(message)
  })

  it('refuses absurd nesting', () => {
    expect(() => parseXml('<a>'.repeat(100) + '</a>'.repeat(100))).toThrow(/nested too deeply/)
  })
})

describe('writing helpers', () => {
  it('escapes markup and drops characters XML forbids', () => {
    expect(esc('Tom & "Jerry" <run>\u0001\'s')).toBe('Tom &amp; &quot;Jerry&quot; &lt;run&gt;&apos;s')
  })

  it('formats finite numbers only, without trailing zeros', () => {
    expect(num(1.5, 3)).toBe('1.5')
    expect(num(2, 2)).toBe('2')
    expect(num(-33.8688197, 7)).toBe('-33.8688197')
    expect(num(Number.NaN, 2)).toBeNull()
    expect(num(Infinity, 2)).toBeNull()
    expect(num(null, 2)).toBeNull()
    expect(num(undefined, 2)).toBeNull()
  })
})
