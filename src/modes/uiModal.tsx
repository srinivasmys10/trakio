import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useMode } from './ModeContext'
import { cx } from './format'

// ─── Mode dialog ─────────────────────────────────────────────────────────────
// A native <dialog> opened with showModal(): focus is trapped, Escape closes it
// and it stays inside the mode's root element, so the mode's scoped styles apply.
// Colours, fonts and shape come from the --md-* variables each mode sets.

export function ModeModal({
  open, onOpenChange, eyebrow, title, description, children, footer, size = 'md',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}) {
  if (!open) return null
  return (
    <OpenModal onClose={() => onOpenChange(false)} eyebrow={eyebrow} title={title} description={description} footer={footer} size={size}>
      {children}
    </OpenModal>
  )
}

function OpenModal({
  onClose, eyebrow, title, description, children, footer, size,
}: {
  onClose: () => void
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size: 'sm' | 'md' | 'lg'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  return (
    <dialog
      ref={ref}
      className={cx('md-panel', `md-panel--${size}`)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => { event.preventDefault(); closeRef.current() }}
      onClick={(event) => { if (event.target === event.currentTarget) closeRef.current() }}
    >
      <div className="md-inner">
        <div className="md-head">
          <div className="md-head__text">
            {eyebrow ? <span className="md-eyebrow">{eyebrow}</span> : null}
            <h2 id={titleId} className="md-title">{title}</h2>
            {description ? <p id={descId} className="md-desc">{description}</p> : null}
          </div>
          <button type="button" className="md-close" aria-label="Close dialog" onClick={() => closeRef.current()}>
            ×
          </button>
        </div>
        <div className="md-body">{children}</div>
        {footer ? <div className="md-foot">{footer}</div> : null}
      </div>
    </dialog>
  )
}


// ─── Small shared controls ───────────────────────────────────────────────────

export function ThemeButton({ className }: { className?: string }) {
  const { theme, toggleTheme } = useMode()
  return (
    <button
      type="button"
      className={className}
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
      title={theme === 'dark' ? 'Light reading' : 'Dark reading'}
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  )
}

