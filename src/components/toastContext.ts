import { createContext, useContext } from 'react'

export type ToastTone = 'success' | 'error' | 'info'

export interface ToastAction {
  label: string
  onAction: () => void
}

export interface ToastInput {
  title: string
  description?: string
  tone?: ToastTone
  action?: ToastAction
  /** Defaults to 4500 ms, or 8000 ms when the toast has an action. */
  durationMs?: number
}

export type ToastFn = (input: ToastInput) => void

export const ToastContext = createContext<ToastFn | null>(null)

function noop(): void {}

/** Returns the toast function. Outside a provider it is a no-op, so callers never crash. */
export function useToast(): ToastFn {
  return useContext(ToastContext) ?? noop
}
