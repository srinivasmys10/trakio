import { useEffect, useState } from 'react'
import { localISO } from '../lib/dates'

/**
 * Today's local ISO date ("YYYY-MM-DD"), refreshed at local midnight and when
 * the tab becomes visible again. Keeps date-dependent renders pure (no
 * `new Date()` during render) and lets components update on day rollover.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => localISO(new Date()))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null

    const scheduleMidnight = () => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      const ms = Math.max(1000, next.getTime() - now.getTime())
      timer = setTimeout(() => {
        setToday(localISO(new Date()))
        scheduleMidnight()
      }, ms)
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') setToday(localISO(new Date()))
    }

    scheduleMidnight()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return today
}
