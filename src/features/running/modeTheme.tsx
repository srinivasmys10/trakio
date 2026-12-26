import { useTheme } from '../../hooks/useTheme'
import type { ModeId } from '../../lib/modeIds'
import type { ReactNode } from 'react'
import { modeThemeStyle } from './modeThemeStyle'
import './modeTheme.css'

/**
 * Presentation-only mode theme for shared pages (the recorder and saved-run detail).
 * It maps the mode's palette onto the standard --* tokens those pages already use,
 * without mounting the mode shell or setting html[data-mode].
 */
export function ModeThemeScope({ mode, children }: { mode: ModeId | null; children: ReactNode }) {
  const { theme } = useTheme()
  if (!mode) return <>{children}</>
  return <div className="rd-theme" data-rd-theme={mode} style={modeThemeStyle(mode, theme)}>{children}</div>
}
