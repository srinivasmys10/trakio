import { createContext, useContext } from 'react'
import type { ArcadeSummary } from '../../lib/arcade'

export interface ArcadeContextValue {
  summary: ArcadeSummary | null
  openPlayer: () => void
}

export const ArcadeContext = createContext<ArcadeContextValue | null>(null)

export function useArcade(): ArcadeContextValue {
  const value = useContext(ArcadeContext)
  if (!value) throw new Error('useArcade must be used inside ArcadeShell')
  return value
}
