import { useLocation } from 'react-router-dom'
import { isModeId, type ModeId } from '../../lib/modeIds'

const MODE_PARAM = 'mode'

/** Reads ?mode= on a shared page opened from inside a mode; ignores invalid values. */
export function requestedMode(search: string): ModeId | null {
  const value = new URLSearchParams(search).get(MODE_PARAM)
  return isModeId(value) ? value : null
}

/** The mode whose shell contains this pathname, if any. */
export function modeFromPathname(pathname: string): ModeId | null {
  const [, first = ''] = pathname.split('/')
  return isModeId(first) ? first : null
}

/** Adds ?mode= to a shared-page link, preserving any existing query and hash. */
export function withModeQuery(path: string, mode: ModeId | null | undefined): string {
  if (!mode) return path
  const [beforeHash, hash] = path.split('#')
  const [pathname, query = ''] = beforeHash.split('?')
  const params = new URLSearchParams(query)
  params.set(MODE_PARAM, mode)
  const next = `${pathname}?${params.toString()}`
  return hash ? `${next}#${hash}` : next
}

export function useRequestedMode(): ModeId | null {
  const { search } = useLocation()
  return requestedMode(search)
}

/** Adds the current or requested mode when the pill links back to the recorder. */
export function useModeRecordPath(): string {
  const { pathname, search } = useLocation()
  return withModeQuery('/record', requestedMode(search) ?? modeFromPathname(pathname))
}
