import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadModeState, saveModeState } from '../../lib/modeState'
import { readString, writeString } from '../../lib/localStore'
import { useMode } from '../ModeContext'
import { useModeActivity } from '../data'
import { useGaugeWeek } from './useGaugeWeek'
import {
  computeReadiness, loadFactors, recentTrainingDays,
  removeCheckIn, writeCheckIn,
  type GaugeCheckIn, type GaugeStorage, type GaugeVerdict, type LoadFactors,
} from './model'
import {
  gaugePayload, replaceLocalCheckIns, sanitizeGaugePayload, scanLocalCheckIns,
  type GaugeCheckIns,
} from './gaugeState'

export function localGaugeStorage(): GaugeStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function pendingKey(userId: string | null): string {
  return `trakio:gauge:${userId ?? 'guest'}:pending`
}

function hasPendingGauge(userId: string | null): boolean {
  return readString(pendingKey(userId)) === '1'
}

function setPendingGauge(userId: string | null, pending: boolean): void {
  if (pending) {
    writeString(pendingKey(userId), '1')
    return
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(pendingKey(userId))
  } catch { /* ignore */ }
}

export interface GaugeCheckInsStore {
  checkIns: GaugeCheckIns
  get: (date: string) => GaugeCheckIn | null
  save: (checkIn: GaugeCheckIn) => void
  remove: (date: string) => void
}

/**
 * Account-backed Gauge check-ins with a per-date localStorage cache.
 * Local values render immediately; the server copy is reconciled on mount and
 * every change is saved locally first so offline edits keep working.
 */
export function useGaugeCheckIns(userId: string | null): GaugeCheckInsStore {
  const [snapshot, setSnapshot] = useState(() => ({
    owner: userId,
    checkIns: scanLocalCheckIns(localGaugeStorage(), userId),
  }))
  const checkIns = snapshot.owner === userId
    ? snapshot.checkIns
    : scanLocalCheckIns(localGaugeStorage(), userId)
  const latest = useRef(snapshot)
  const version = useRef(0)

  useEffect(() => {
    if (!userId) return
    let active = true
    const started = version.current
    const local = scanLocalCheckIns(localGaugeStorage(), userId)

    if (hasPendingGauge(userId)) {
      if (Object.keys(local).length === 0) {
        setPendingGauge(userId, false)
        return
      }
      void saveModeState(userId, 'gauge', gaugePayload(local))
        .then(() => { if (active && version.current === started) setPendingGauge(userId, false) })
        .catch(() => { /* keep local cache and retry next visit */ })
      return () => { active = false }
    }

    void loadModeState(userId, 'gauge')
      .then(payload => {
        if (!active || version.current !== started) return
        if (payload !== null) {
          const remote = sanitizeGaugePayload(payload)
          replaceLocalCheckIns(localGaugeStorage(), userId, remote)
          latest.current = { owner: userId, checkIns: remote }
          setSnapshot({ owner: userId, checkIns: remote })
          return
        }
        if (Object.keys(local).length === 0) return
        setPendingGauge(userId, true)
        void saveModeState(userId, 'gauge', gaugePayload(local))
          .then(() => { if (active && version.current === started) setPendingGauge(userId, false) })
          .catch(() => { /* keep local; retry next visit */ })
      })
      .catch(() => { /* offline: keep the local cache */ })

    return () => { active = false }
  }, [userId])

  const commit = useCallback((date: string, checkIn: GaugeCheckIn | null) => {
    version.current += 1
    const savedVersion = version.current
    const base = latest.current.owner === userId
      ? latest.current.checkIns
      : scanLocalCheckIns(localGaugeStorage(), userId)
    const next: GaugeCheckIns = { ...base }
    const storage = localGaugeStorage()
    if (checkIn) {
      next[date] = checkIn
      writeCheckIn(storage, userId, checkIn)
    } else {
      delete next[date]
      removeCheckIn(storage, userId, date)
    }
    latest.current = { owner: userId, checkIns: next }
    setSnapshot({ owner: userId, checkIns: next })
    if (userId) {
      setPendingGauge(userId, true)
      void saveModeState(userId, 'gauge', gaugePayload(next))
        .then(() => { if (version.current === savedVersion) setPendingGauge(userId, false) })
        .catch(() => { /* local cache stays authoritative until the next save succeeds */ })
    }
  }, [userId])

  const get = useCallback((date: string) => checkIns[date] ?? null, [checkIns])
  const save = useCallback((checkIn: GaugeCheckIn) => commit(checkIn.date, checkIn), [commit])
  const remove = useCallback((date: string) => commit(date, null), [commit])

  return { checkIns, get, save, remove }
}

/** The saved check-in and computed verdict for today, synced with the account. */
export function useGaugeReading() {
  const { today, userId } = useMode()
  const week = useGaugeWeek(today)
  const activity = useModeActivity(today)
  const todayNode = week.dayFor(today)
  const plannedSets = useMemo(
    () => todayNode.slots.reduce((sum, slot) => sum + slot.sets, 0),
    [todayNode.slots],
  )
  const recentActive = useMemo(() => recentTrainingDays(activity.days, today), [activity.days, today])
  const factors: LoadFactors = useMemo(() => loadFactors(recentActive, plannedSets), [recentActive, plannedSets])
  const checkIns = useGaugeCheckIns(userId)
  const checkIn: GaugeCheckIn | null = checkIns.get(today)
  const verdict: GaugeVerdict | null = useMemo(() => computeReadiness(checkIn, factors), [checkIn, factors])
  return { week, todayNode, activity, plannedSets, recentActive, factors, checkIn, verdict, checkIns }
}
