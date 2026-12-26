import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Updater = (next: unknown) => void
interface HookSlot {
  value?: unknown
  initialized?: boolean
  pending?: { has: boolean; next: unknown }
  deps?: unknown[]
  ref?: { current: unknown }
}

const harness = vi.hoisted(() => {
  const slots: HookSlot[] = []
  let cursor = 0
  let dirty = false
  let pendingEffects: Array<() => void> = []

  const depsEqual = (a: unknown[] | undefined, b: unknown[] | undefined): boolean =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((value, index) => Object.is(value, b[index]))

  const reset = () => {
    slots.length = 0
    cursor = 0
    dirty = false
    pendingEffects = []
  }

  const useState = (initial: unknown): [unknown, Updater] => {
    const index = cursor++
    const slot = (slots[index] ??= {})
    if (!slot.initialized) {
      slot.value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      slot.initialized = true
    }
    if (slot.pending?.has) {
      const next = slot.pending.next
      slot.pending = undefined
      if (typeof next === 'function') {
        const previous = slot.value
        const updater = next as (previous: unknown) => unknown
        slot.value = updater(previous)
        // StrictMode invokes functional updaters twice.
        void updater(previous)
      } else {
        slot.value = next
      }
    }
    const set = (next: unknown) => {
      const current = slots[index]
      current.pending = { has: true, next }
      dirty = true
    }
    return [slot.value, set]
  }

  const useRef = (initial: unknown) => {
    const index = cursor++
    const slot = (slots[index] ??= {})
    if (!slot.ref) slot.ref = { current: initial }
    return slot.ref
  }

  const useCallback = (fn: unknown, deps?: unknown[]) => {
    const index = cursor++
    const slot = (slots[index] ??= {})
    if (!slot.deps || !depsEqual(slot.deps, deps)) {
      slot.deps = deps
      slot.value = fn
    }
    return slot.value
  }

  const useEffect = (fn: () => void, deps?: unknown[]) => {
    const index = cursor++
    const slot = (slots[index] ??= {})
    if (!slot.deps || !depsEqual(slot.deps, deps)) {
      slot.deps = deps
      pendingEffects.push(fn)
    }
  }

  const render = <T,>(hook: () => T): T => {
    let result!: T
    for (let pass = 0; pass < 10; pass++) {
      dirty = false
      cursor = 0
      pendingEffects = []
      result = hook()
      const effects = pendingEffects
      pendingEffects = []
      for (const effect of effects) effect()
      if (!dirty) break
    }
    return result
  }

  return { reset, render, useState, useRef, useCallback, useEffect }
})

vi.mock('react', () => ({
  useState: harness.useState,
  useRef: harness.useRef,
  useCallback: harness.useCallback,
  useEffect: harness.useEffect,
}))

import { EMPTY_RELAY, loadRelay, saveRelay, useRelayState, type CrewMember } from './storage'

const member = (overrides: Partial<CrewMember> = {}): CrewMember => ({
  id: 'crew_1',
  name: 'Priya',
  role: 'Anchor leg',
  sessionsTarget: 4,
  kmTarget: 40,
  color: 1,
  joinedOn: '2026-12-21',
  doneDates: [],
  ...overrides,
})

const memory = new Map<string, string>()
const storage = {
  get length() { return memory.size },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.get(key) ?? null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key) },
  setItem: (key: string, value: string) => { memory.set(key, value) },
}

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('localStorage', storage)
  harness.reset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useRelayState', () => {
  it('computes and persists updates outside the state updater', () => {
    const setItem = vi.spyOn(storage, 'setItem')
    const initial = harness.render(() => useRelayState('user-a'))
    expect(initial[0].joined).toBe(false)
    let updaterCalls = 0
    initial[1]((previous) => {
      updaterCalls++
      return { ...previous, joined: true }
    })
    expect(updaterCalls).toBe(1)
    expect(setItem).toHaveBeenCalledTimes(1)
    const next = harness.render(() => useRelayState('user-a'))
    expect(next[0].joined).toBe(true)
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(loadRelay('user-a').joined).toBe(true)
  })

  it('reloads and isolates state when the signed-in user changes', () => {
    saveRelay('user-a', { ...EMPTY_RELAY, joined: true, members: [member()] })
    saveRelay('user-b', { ...EMPTY_RELAY, members: [member({ id: 'crew_b', name: 'Sam' })] })

    const a = harness.render(() => useRelayState('user-a'))
    expect(a[0].members.map(m => m.name)).toEqual(['Priya'])

    const b = harness.render(() => useRelayState('user-b'))
    expect(b[0].members.map(m => m.name)).toEqual(['Sam'])
    b[1](previous => ({ ...previous, goal: 'km' }))
    const bNext = harness.render(() => useRelayState('user-b'))
    expect(bNext[0].goal).toBe('km')
    expect(loadRelay('user-b').goal).toBe('km')
    expect(loadRelay('user-a').goal).toBe('sessions')
    expect(loadRelay('user-a').joined).toBe(true)

    const back = harness.render(() => useRelayState('user-a'))
    expect(back[0].joined).toBe(true)
    expect(back[0].members.map(m => m.name)).toEqual(['Priya'])
  })
})
