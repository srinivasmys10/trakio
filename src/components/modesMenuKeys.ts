// ─── Mode menu keyboard helpers ─────────────────────────────────────────────
// Pure index maths for the header Modes menu so roving focus, wrapping and
// type-ahead can be tested without a DOM.

/** Target index for ArrowUp/ArrowDown/Home/End, or null for other keys. */
export function menuNavigationIndex(
  key: string,
  currentIndex: number,
  count: number,
): number | null {
  if (count <= 0) return null
  const current = Math.min(Math.max(0, currentIndex), count - 1)
  switch (key) {
    case 'ArrowDown':
      return (current + 1) % count
    case 'ArrowUp':
      return (current - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * Finds the next item matching a type-ahead buffer, wrapping around the list.
 * A repeated single character (e.g. pressing “c” twice) cycles through items
 * starting with that character, per the WAI-ARIA menu pattern.
 */
export function menuTypeaheadIndex(
  labels: readonly string[],
  buffer: string,
  currentIndex: number,
): number {
  const count = labels.length
  if (count === 0) return -1
  const query = buffer.toLowerCase()
  if (!query) return -1
  const repeated = query.length > 1 && [...query].every(char => char === query[0])
  const needle = repeated ? query[0] : query
  const startOffset = repeated ? 1 : 0
  const start = Math.min(Math.max(0, currentIndex), count - 1) + startOffset
  for (let offset = 0; offset < count; offset++) {
    const index = (start + offset) % count
    if (labels[index].toLowerCase().startsWith(needle)) return index
  }
  return -1
}
