import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({
  supabase: {},
  supabaseUrl: 'https://test.supabase.co',
}))

import { MODE_IDS, type ModeId } from '../lib/modeIds'
import { MODES, MODE_SECTIONS, modePath } from './registry'
import ArcadeMode from './arcade'
import PaperMode from './paper'
import AtlasMode from './atlas'
import BlueprintMode from './blueprint'
import KineticMode from './kinetic'
import CampMode from './camp'
import ScoreMode from './score'
import MatchdayMode from './matchday'
import TminusMode from './tminus'
import CadenceMode from './cadence'
import AllotmentMode from './allotment'
import LoomMode from './loom'
import MicroclimateMode from './microclimate'
import GaugeMode from './gauge'
import FieldLabMode from './fieldlab'
import RelayMode from './relay'
import LongGameMode from './longgame'

const sources = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const MODE_COMPONENTS: Record<ModeId, React.ComponentType> = {
  arcade: ArcadeMode,
  paper: PaperMode,
  atlas: AtlasMode,
  blueprint: BlueprintMode,
  kinetic: KineticMode,
  camp: CampMode,
  score: ScoreMode,
  matchday: MatchdayMode,
  tminus: TminusMode,
  cadence: CadenceMode,
  allotment: AllotmentMode,
  loom: LoomMode,
  microclimate: MicroclimateMode,
  gauge: GaugeMode,
  fieldlab: FieldLabMode,
  relay: RelayMode,
  longgame: LongGameMode,
}

// A tiny localStorage so initialization never touches a browser store.
const memory = new Map<string, string>()
const storage = {
  get length() { return memory.size },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.get(key) ?? null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key) },
  setItem: (key: string, value: string) => { memory.set(key, value) },
}

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('localStorage', storage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('mode routes and lazy wiring', () => {
  it('lazy-loads and routes every registered mode in App.tsx', () => {
    const app = sources['/src/App.tsx']
    expect(app).toBeTruthy()
    for (const mode of MODES) {
      const id = mode.id
      const lazy = app.match(new RegExp(`const\\s+(\\w+)\\s*=\\s*lazy\\(\\(\\)\\s*=>\\s*import\\('\\./modes/${id}'\\)\\)`))
      expect(lazy, `lazy import for ${id}`).not.toBeNull()
      const component = lazy?.[1] ?? ''
      expect(app).toMatch(new RegExp(`<Route\\s+path="/${id}/\\*"\\s+element=\\{<ModeRoute><${component}\\s*/>\\s*</ModeRoute>\\}\\s*/>`))
    }
    expect(MODES.map(mode => mode.id)).toEqual([...MODE_IDS])
  })

  it('declares the four section routes plus the catch-all redirect in every mode folder', () => {
    for (const mode of MODES) {
      const source = sources[`/src/modes/${mode.id}/index.tsx`]
      expect(source, `index.tsx for ${mode.id}`).toBeTruthy()
      for (const section of MODE_SECTIONS) {
        const segment = mode.segments[section]
        if (segment === '') expect(source).toMatch(/<Route\s+index\s+element=/)
        else expect(source).toContain(`path="${segment}"`)
      }
      expect(source).toMatch(new RegExp(`<Route\\s+path="\\*"\\s+element=\\{<Navigate\\s+to="/${mode.id}"\\s+replace\\s*/>\\}\\s*/>`))
    }
  })

  it('keeps each mode folder isolated and central wiring limited to the known files', () => {
    const central = new Set([
      '/src/App.tsx',
      '/src/modes/registry.ts',
      '/src/modes/ModeContext.ts',
      '/src/lib/modeIds.ts',
      '/src/lib/localStore.ts',
    ])
    const isTest = (file: string) => /\.test\.(ts|tsx)$/.test(file)

    for (const id of MODE_IDS) {
      const modePrefix = `/src/modes/${id}/`
      const modeFiles = Object.entries(sources).filter(
        ([file]) => file.startsWith(modePrefix) && !isTest(file),
      )
      expect(modeFiles.some(([file]) => file.endsWith('/index.tsx'))).toBe(true)

      // No mode imports another mode's folder; shared code lives outside mode folders.
      for (const [file, source] of modeFiles) {
        for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
          const specifier = match[1]
          for (const other of MODE_IDS) {
            if (other === id) continue
            if (
              specifier === `../${other}` ||
              specifier.startsWith(`../${other}/`) ||
              specifier.includes(`/modes/${other}/`) ||
              specifier.endsWith(`/modes/${other}`)
            ) {
              throw new Error(`${file} imports ${specifier} from another mode (${other})`)
            }
          }
        }
      }

      // Any central wiring for this mode lives only in the known central files.
      const pathPattern = new RegExp(
        `modes/${id}\\b|['"\`]/${id}(?:['"\`/?#])|trakio:${id}:`,
      )
      for (const [file, source] of Object.entries(sources)) {
        if (central.has(file) || isTest(file) || file.startsWith(modePrefix)) continue
        expect(source, `${file} should not wire mode ${id}`).not.toMatch(pathPattern)
      }
    }
  })

  it('renders every mode section route on the server without crashing', () => {
    for (const mode of MODES) {
      const Component = MODE_COMPONENTS[mode.id]
      for (const section of MODE_SECTIONS) {
        const path = modePath(mode.id, section)
        const html = renderToString(
          createElement(
            MemoryRouter,
            { initialEntries: [path] },
            createElement(Component),
          ),
        )
        expect(html.length, `${mode.id} ${section} markup`).toBeGreaterThan(100)
        expect(html, `${mode.id} ${section} shell`).toContain(mode.sectionLabels[section])
      }
    }
  })
})
