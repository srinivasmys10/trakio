import { useMemo } from 'react'
import { useModeActivity, useRunPlan, useWeekPlan } from '../data'
import { weekStartOf } from '../format'
import {
  cheerCount,
  crewWeekKm,
  crewWeekSessions,
  myActiveDates,
  useRelayState,
  weekDates,
  weekPassCount,
  type UpdateRelay,
} from './storage'

export { cheerCount, weekPassCount }

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** Everything the relay pages read: local crew state plus real training data for this week. */
export function useRelayBoard(today: string, userId: string | null) {
  const [relay, updateRelay] = useRelayState(userId)
  const plan = useWeekPlan(today)
  const activity = useModeActivity(today)
  const runs = useRunPlan(today)

  const weekStart = weekStartOf(today)
  const dates = useMemo(() => weekDates(weekStart), [weekStart])
  const weekEnd = dates[dates.length - 1]

  const activityByDate = useMemo(
    () => new Map(activity.days.map(day => [day.date, day.count])),
    [activity.days],
  )

  const myDoneDates = useMemo(
    () => myActiveDates(dates, activityByDate, plan),
    [dates, activityByDate, plan],
  )

  const myWeekKm = useMemo(() => {
    const total = runs.history.reduce((sum, entry) => {
      if (entry.date < weekStart || entry.date > weekEnd) return sum
      return sum + (entry.distanceM ?? 0) / 1000
    }, 0)
    return round1(total)
  }, [runs.history, weekStart, weekEnd])

  const crewSessions = crewWeekSessions(relay.members, dates)
  const crewKm = crewWeekKm(relay.members, dates)
  const myValue = relay.goal === 'sessions' ? myDoneDates.size : myWeekKm
  const crewValue = relay.goal === 'sessions' ? crewSessions : crewKm
  const target = relay.targets[relay.goal]
  const combined = round1(myValue + crewValue)
  const pct = target > 0 ? Math.min(100, Math.round((combined / target) * 100)) : 0

  return {
    relay,
    updateRelay: updateRelay as UpdateRelay,
    plan,
    activity,
    runs,
    weekStart,
    weekEnd,
    dates,
    activityByDate,
    myDoneDates,
    myWeekSessions: myDoneDates.size,
    myWeekKm,
    crewSessions,
    crewKm,
    myValue,
    crewValue,
    target,
    combined,
    pct,
  }
}

export type RelayBoard = ReturnType<typeof useRelayBoard>

export function roundKm(value: number): number {
  return round1(value)
}
