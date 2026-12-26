import type { CSSProperties } from 'react'
import type { ModeId } from '../../lib/modeIds'
import { MODE_THEMES } from '../../modes/modeThemes'

/**
 * Maps a mode palette onto the standard --* tokens used by shared running pages
 * (runDetail.css / record.css), without mounting the mode shell.
 */
export function modeThemeStyle(mode: ModeId, theme: 'light' | 'dark'): CSSProperties {
  const t = MODE_THEMES[mode][theme]
  return {
    '--bg': t.bg,
    '--bg-card': t.bgCard,
    '--surface': t.surface,
    '--surface-hover': t.track,
    '--bg-input': t.input,
    '--border': t.border,
    '--border-input': t.borderInput,
    '--border-subtle': t.border,
    '--text-primary': t.text,
    '--text-secondary': t.muted,
    '--text-muted': t.muted,
    '--text-faint': `color-mix(in srgb, ${t.muted} 65%, transparent)`,
    '--green': t.accent,
    '--on-accent': t.onAccent,
    '--amber': t.amber,
    '--bg-track': t.track,
    '--radius-card': t.radius,
    '--font-mono': t.mono,
    '--font-body': t.font,
    '--font-display': t.display,
    '--radius-control': t.btnRadius,
    '--route': t.accent,
    '--route-start': t.accent,
    '--route-finish': t.amber,
    '--track-green': t.accent,
    '--flare': t.amber,
    '--rd-btn-radius': t.btnRadius,
    '--focus-ring': t.accent,
    ...(t.shadow ? { '--shadow': t.shadow } : {}),
    backgroundColor: t.bg,
    color: t.text,
    fontFamily: t.font,
    colorScheme: MODE_THEMES[mode].scheme ?? theme,
  } as CSSProperties
}
