import { useState, useEffect } from 'react'
import type { Theme } from '../types'
import { LS_KEYS, readString, writeString } from '../lib/localStore'

function applyTheme(theme: Theme) {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light')
  } else {
    document.documentElement.removeAttribute('data-theme')
  }
  // Keep the browser UI chrome consistent with the active theme.
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'light' ? '#eef0e8' : '#000000')
}

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = readString(LS_KEYS.theme)
    if (saved === 'light' || saved === 'dark') return saved
    // Server-rendered smoke tests / prerender have no window; default to dark.
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark'
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  })

  useEffect(() => {
    applyTheme(theme)
    writeString(LS_KEYS.theme, theme)
  }, [theme])

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')

  return { theme, toggleTheme }
}
