import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { RunEntry } from './history'
import RunStats from './RunStats'
import WeekDetailDialog from './WeekDetailDialog'

const TODAY = '2026-12-24'

function entry(date: string, activityType: RunEntry['activityType'], title: string, km: number): RunEntry {
  return {
    key: `f:${date}:${title}`,
    date,
    title,
    activityType,
    distanceM: km * 1000,
    durationS: km * 300,
    notes: null,
    freeRun: null,
  }
}

const history = [
  entry('2026-12-24', 'walk', 'Evening Walk', 4),
  entry('2026-12-23', 'run', 'Tempo Run', 10),
  entry('2026-12-17', 'run', 'Easy Run', 8),
]

describe('RunStats', () => {
  it('renders the weekly progress graph with activity filter and details controls', () => {
    const html = renderToString(createElement(RunStats, { history, today: TODAY }))
    expect(html).toContain('Progress')
    expect(html).toContain('Weekly progress')
    expect(html).toContain('All')
    expect(html).toContain('Run')
    expect(html).toContain('Walk')
    expect(html).toContain('Details')
    expect(html).toContain('View week details')
    expect(html).toContain('2 activities')
    expect(html).toContain('runs')
    expect(html).toContain('walks')
  })
})

describe('WeekDetailDialog', () => {
  it('renders week totals, activity breakdown and entries', () => {
    const html = renderToString(
      createElement(MemoryRouter, null,
        createElement(WeekDetailDialog, {
          weekStart: '2026-12-21',
          weekStarts: ['2026-12-14', '2026-12-21'],
          history,
          today: TODAY,
          range: 12,
          activity: 'all',
          onWeekChange: () => {},
          onClose: () => {},
        }),
      ),
    )
    const text = html.replace(/<!-- -->/g, '')
    expect(text).toContain('Week of 21 Dec')
    expect(text).toContain('This week')
    expect(text).toContain('14 km')
    expect(text).toContain('2 activities')
    expect(text).toContain('By activity')
    expect(text).toContain('Tempo Run')
    expect(text).toContain('Evening Walk')
    expect(text).toContain('Previous week')
    expect(text).toContain('Close')
  })
})
