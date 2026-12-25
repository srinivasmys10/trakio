import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useToday } from '../hooks/useToday'
import { useFavourites } from '../hooks/useFavourites'
import { useTheme } from '../hooks/useTheme'
import { useToast } from '../components/toastContext'
import { toErrorMessage } from '../lib/errors'
import type { Theme } from '../types'
import { getMode, sectionForPath, type ModeDef, type ModeId, type ModeSection } from './registry'
import { setPreferredMode, usePreferredMode } from './preferredMode'

export interface ModeContextValue {
  mode: ModeDef
  section: ModeSection
  userId: string | null
  today: string
  displayName: string
  firstName: string
  isDefault: boolean
  exit: () => Promise<void>
  makeDefault: () => Promise<void>
  favourites: ReadonlySet<number>
  toggleFavourite: (exerciseId: number) => void
  theme: Theme
  toggleTheme: () => void
  /** Called after any change to real training data (Arcade refreshes its XP). */
  notifyChange: () => void
  onChange: (listener: () => void) => () => void
}

export const ModeContext = createContext<ModeContextValue | null>(null)

export function useMode(): ModeContextValue {
  const value = useContext(ModeContext)
  if (!value) throw new Error('useMode must be used inside a mode shell')
  return value
}

const THEME_COLORS: Record<ModeId, { light: string; dark: string }> = {
  arcade: { light: '#07091c', dark: '#07091c' },
  paper: { light: '#fffefb', dark: '#17140f' },
  atlas: { light: '#f1eadf', dark: '#080b10' },
  blueprint: { light: '#e9e0ca', dark: '#0b2b64' },
  kinetic: { light: '#f4f2ea', dark: '#0e0e0e' },
  camp: { light: '#f1f4f5', dark: '#0a1824' },
  score: { light: '#e9dfc8', dark: '#11101a' },
  matchday: { light: '#f2f0e4', dark: '#0a2318' },
  tminus: { light: '#f4efe3', dark: '#0f1110' },
  cadence: { light: '#f0f3f4', dark: '#0d1118' },
  allotment: { light: '#f2ead8', dark: '#101a12' },
  loom: { light: '#efe8d8', dark: '#171410' },
  microclimate: { light: '#e9f0f2', dark: '#0b1620' },
  gauge: { light: '#f0f3ee', dark: '#0d1512' },
  fieldlab: { light: '#f1eee6', dark: '#12100d' },
  relay: { light: '#f5efe8', dark: '#141210' },
  longgame: { light: '#f3eee4', dark: '#101418' },
}

/**
 * Shared shell behaviour for every mode: document chrome (data-mode, browser
 * colour, title), the signed-in athlete, favourites, theme, Exit and Make default.
 */
export function useModeShell(id: ModeId): ModeContextValue {
  const mode = getMode(id)
  const { user } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const toast = useToast()
  const today = useToday()
  const { favourites, toggleFavourite } = useFavourites()
  const { theme, toggleTheme } = useTheme()
  const preferred = usePreferredMode(user?.id ?? null)
  const section = sectionForPath(mode, pathname)

  const displayName = user?.name?.trim() || user?.email?.split('@')[0] || 'Athlete'
  const firstName = displayName.split(/\s+/)[0] || 'Athlete'

  useEffect(() => {
    const html = document.documentElement
    html.dataset.mode = id
    return () => { delete html.dataset.mode }
  }, [id])

  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    const previous = meta?.getAttribute('content')
    meta?.setAttribute('content', THEME_COLORS[id][theme])
    return () => { if (meta && previous) meta.setAttribute('content', previous) }
  }, [id, theme])

  useEffect(() => {
    const previous = document.title
    document.title = `${mode.sectionLabels[section]} — Trakio ${mode.label}`
    return () => { document.title = previous }
  }, [mode, section])

  const listeners = useRef(new Set<() => void>())
  const notifyChange = useCallback(() => {
    for (const listener of listeners.current) listener()
  }, [])
  const onChange = useCallback((listener: () => void) => {
    listeners.current.add(listener)
    return () => { listeners.current.delete(listener) }
  }, [])

  const exit = useCallback(async () => {
    if (preferred) {
      try {
        await setPreferredMode(null)
      } catch (e: unknown) {
        toast({ title: 'Left the mode on this device only', description: toErrorMessage(e, 'Could not update your account.'), tone: 'info' })
      }
    }
    navigate('/workout')
  }, [preferred, navigate, toast])

  const makeDefault = useCallback(async () => {
    try {
      await setPreferredMode(id)
      toast({ title: `${mode.label} is your default`, description: 'Trakio opens in this mode until you exit it.', tone: 'success' })
    } catch (e: unknown) {
      toast({ title: `${mode.label} is your default on this device`, description: toErrorMessage(e, 'Could not save it to your account.'), tone: 'info' })
    }
  }, [id, mode.label, toast])

  return useMemo(() => ({
    mode, section, userId: user?.id ?? null, today, displayName, firstName,
    isDefault: preferred === id, exit, makeDefault, favourites, toggleFavourite,
    theme, toggleTheme, notifyChange, onChange,
  }), [mode, section, user?.id, today, displayName, firstName, preferred, id, exit, makeDefault,
    favourites, toggleFavourite, theme, toggleTheme, notifyChange, onChange])
}
