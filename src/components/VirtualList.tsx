import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, Key, ReactNode } from 'react'

interface VirtualListProps<T> {
  items: readonly T[]
  /** Fixed pixel height for each row, or a function returning one per item. */
  itemHeight: number | ((item: T, index: number) => number)
  renderItem: (item: T, index: number) => ReactNode
  getKey: (item: T, index: number) => Key
  /** Extra pixels rendered above and below the viewport. */
  overscan?: number
  /**
   * When set, the list scrolls inside its own box of this max height.
   * Otherwise it virtualizes against the window scroll position.
   */
  maxHeight?: number
  style?: CSSProperties
  ariaLabel?: string
}

interface Viewport { start: number; height: number }

function findIndex(offsets: number[], y: number): number {
  // Largest i such that offsets[i] <= y.
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (offsets[mid] <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Lightweight fixed-row virtualizer. Renders only the rows intersecting the
 * viewport (plus overscan), which keeps long lists like the exercise library
 * and picker fast to mount and filter. Viewport measurements are kept separate
 * from the item list so filtering re-renders synchronously in one pass.
 */
export default function VirtualList<T>({
  items, itemHeight, renderItem, getKey, overscan = 120, maxHeight, style, ariaLabel,
}: VirtualListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<Viewport>(() => ({
    start: 0,
    // Window-scrolled lists start below the page header/search/filter chrome,
    // so only part of the viewport is actually visible. A conservative initial
    // estimate avoids mounting rows that are already offscreen; the effect
    // below measures the exact list rect on the first frame.
    height: maxHeight ?? (
      typeof window !== 'undefined' ? Math.max(160, window.innerHeight - 260) : 600
    ),
  }))

  const layout = useMemo(() => {
    const heights: number[] = new Array(items.length)
    const offsets: number[] = new Array(items.length + 1)
    let total = 0
    for (let i = 0; i < items.length; i++) {
      offsets[i] = total
      const h = typeof itemHeight === 'number' ? itemHeight : itemHeight(items[i], i)
      heights[i] = h
      total += h
    }
    offsets[items.length] = total
    return { heights, offsets, total }
  }, [items, itemHeight])

  const { start, end } = useMemo(() => {
    if (items.length === 0) return { start: 0, end: 0 }
    const from = Math.max(0, viewport.start - overscan)
    const to = viewport.start + viewport.height + overscan
    const maxStart = Math.max(0, layout.total - 1)
    const s = findIndex(layout.offsets, Math.min(from, maxStart))
    let e = findIndex(layout.offsets, Math.min(layout.total, to))
    if (e < items.length && layout.offsets[e] < to) e += 1
    e = Math.min(items.length, Math.max(s, e))
    return { start: s, end: e }
  }, [items.length, layout, viewport, overscan])

  useEffect(() => {
    let frame = 0
    const measure = () => {
      const el = listRef.current
      if (!el) return
      let next: Viewport
      if (maxHeight !== undefined) {
        next = { start: el.scrollTop, height: el.clientHeight || maxHeight }
      } else {
        const rect = el.getBoundingClientRect()
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight
        next = {
          start: Math.max(0, -rect.top),
          // Only the part of the window below the list's top edge is visible;
          // using the full window height rendered extra offscreen rows.
          height: Math.max(0, viewportHeight - Math.max(0, rect.top)),
        }
      }
      setViewport(prev => (prev.start === next.start && prev.height === next.height ? prev : next))
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; measure() })
    }
    // First measurement happens on the next frame; scroll/resize updates are throttled.
    schedule()
    const target: EventTarget = maxHeight !== undefined && listRef.current ? listRef.current : window
    target.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const el = listRef.current
    const ro = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (el && ro) ro.observe(el)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      target.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      ro?.disconnect()
    }
  }, [maxHeight, overscan])

  const slice = items.slice(start, end)

  const inner = (
    <div className="vlist-inner" style={{ height: layout.total }} role={ariaLabel ? 'list' : undefined} aria-label={ariaLabel}>
      {slice.map((item, i) => {
        const index = start + i
        const top = layout.offsets[index]
        const height = layout.heights[index]
        return (
          <div
            key={getKey(item, index)}
            className="vlist-row"
            role={ariaLabel ? 'listitem' : undefined}
            style={{ top, height }}
          >
            {renderItem(item, index)}
          </div>
        )
      })}
    </div>
  )

  if (maxHeight !== undefined) {
    return (
      <div
        ref={listRef}
        className="vlist-scroll"
        style={{ maxHeight, ...style }}
      >
        {inner}
      </div>
    )
  }

  return (
    <div ref={listRef} className="vlist" style={style}>
      {inner}
    </div>
  )
}
