import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type ToastFn, type ToastInput, type ToastTone } from './toastContext'
import Icon from './Icon'

// ─── Toasts ──────────────────────────────────────────────────────────────────
// Small, polite notifications with an optional action (used for Undo). Styled
// by `.toast-*` rules in index.css; each mode restyles them via html[data-mode].

interface ToastItem extends ToastInput {
  id: number
  tone: ToastTone
}

let nextToastId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    setItems(current => current.filter(item => item.id !== id))
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
  }, [])

  const toast = useCallback<ToastFn>((input) => {
    const id = nextToastId++
    setItems(current => [...current.slice(-2), { ...input, id, tone: input.tone ?? 'success' }])
    const duration = input.durationMs ?? (input.action ? 8000 : 4500)
    timers.current.set(id, setTimeout(() => dismiss(id), duration))
  }, [dismiss])

  useEffect(() => {
    const map = timers.current
    return () => {
      for (const timer of map.values()) clearTimeout(timer)
      map.clear()
    }
  }, [])

  const value = useMemo(() => toast, [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {items.map(item => (
          <div key={item.id} className={`toast toast--${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}>
            <div className="toast-text">
              <p className="toast-title">{item.title}</p>
              {item.description ? <p className="toast-desc">{item.description}</p> : null}
            </div>
            {item.action ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  const action = item.action
                  dismiss(item.id)
                  action?.onAction()
                }}
              >
                {item.action.label}
              </button>
            ) : null}
            <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismiss(item.id)}>
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
