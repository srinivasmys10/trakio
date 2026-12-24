import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { ModeSlot } from '../data'
import { cx, pad2 } from '../format'
import { TrashIcon } from '../icons'

/** Arcade-styled dialog on a native <dialog> (focus trap, Escape, stays inside .arcade-root). */
export function ArcadeModal({
  open, onOpenChange, eyebrow, title, description, children, footer, size = 'md',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md'
}) {
  if (!open) return null
  return (
    <ArcadeDialog onClose={() => onOpenChange(false)} eyebrow={eyebrow} title={title} description={description} footer={footer} size={size}>
      {children}
    </ArcadeDialog>
  )
}

function ArcadeDialog({ onClose, eyebrow, title, description, children, footer, size }: {
  onClose: () => void; eyebrow?: string; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size: 'sm' | 'md'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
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
      className={cx('aq-modal-panel', size === 'sm' && 'aq-modal-panel--sm')}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); closeRef.current() }}
      onClick={(event) => { if (event.target === event.currentTarget) closeRef.current() }}
    >
      <div className="aq-modal-head">
        <div className="aq-modal-head__text">
          {eyebrow ? <span className="aq-modal-eyebrow">{eyebrow}</span> : null}
          <h2 id={titleId} className="aq-modal-title">{title}</h2>
          {description ? <p className="aq-modal-desc">{description}</p> : null}
        </div>
        <button type="button" className="aq-modal-close" aria-label="Close dialog" onClick={() => closeRef.current()}>×</button>
      </div>
      <div className="aq-modal-body">{children}</div>
      {footer ? <div className="aq-modal-foot">{footer}</div> : null}
    </dialog>
  )
}

export function CheckGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12.5 9.5 18 20 5.5" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="square" strokeLinejoin="miter" />
    </svg>
  )
}

export function ArcadeFace({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true">
      <rect width="32" height="32" fill="#36e7ff" />
      <path d="M6 9h20v4H6z" fill="#ff3d8b" />
      <path d="M8 13h16v10H8z" fill="#ffd2a6" />
      <path d="M10 16h4v3h-4zM18 16h4v3h-4z" fill="#0b0d24" />
      <path d="M12 23h8v2h-8z" fill="#0b0d24" />
      <path d="M11 27h10v3H11z" fill="#ffe14a" />
    </svg>
  )
}

export function BossSprite() {
  return (
    <svg viewBox="0 0 112 82" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="16" y="2" width="16" height="10" fill="#ff3d8b" />
      <rect x="8" y="10" width="16" height="10" fill="#ff3d8b" />
      <rect x="80" y="2" width="16" height="10" fill="#ff3d8b" />
      <rect x="88" y="10" width="16" height="10" fill="#ff3d8b" />
      <rect x="24" y="12" width="64" height="40" fill="#ff3d8b" />
      <rect x="32" y="12" width="48" height="8" fill="#ff77ae" />
      <rect x="24" y="28" width="8" height="24" fill="#d92a70" />
      <rect x="80" y="28" width="8" height="24" fill="#d92a70" />
      <rect x="36" y="22" width="16" height="12" fill="#ffe14a" />
      <rect x="64" y="22" width="16" height="12" fill="#ffe14a" />
      <rect x="44" y="26" width="6" height="8" fill="#0b0d24" />
      <rect x="64" y="26" width="6" height="8" fill="#0b0d24" />
      <rect x="40" y="44" width="32" height="8" fill="#0b0d24" />
      <rect x="44" y="44" width="8" height="8" fill="#f2f4ff" />
      <rect x="60" y="44" width="8" height="8" fill="#f2f4ff" />
      <rect x="12" y="36" width="8" height="24" fill="#b698ff" />
      <rect x="92" y="36" width="8" height="24" fill="#b698ff" />
      <rect x="4" y="52" width="16" height="8" fill="#36e7ff" />
      <rect x="92" y="52" width="16" height="8" fill="#36e7ff" />
      <rect x="36" y="52" width="40" height="16" fill="#3a2a7a" />
      <rect x="48" y="56" width="16" height="8" fill="#36e7ff" />
      <rect x="32" y="68" width="16" height="10" fill="#b698ff" />
      <rect x="64" y="68" width="16" height="10" fill="#b698ff" />
      <rect x="28" y="76" width="24" height="4" fill="#ffe14a" />
      <rect x="60" y="76" width="24" height="4" fill="#ffe14a" />
    </svg>
  )
}

/** A real planner slot rendered as an arcade quest. */
export function QuestRow({ slot, index, busy = false, onToggle, onOpen, onRemove }: {
  slot: ModeSlot; index: number; busy?: boolean; onToggle: () => void; onOpen: () => void; onRemove?: () => void
}) {
  const done = slot.done
  return (
    <li className={cx('aq-obj', done && 'is-done', onRemove && 'aq-obj--removable')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`Mark ${slot.exercise.name} ${done ? 'not done' : 'done'}`}
        className="aq-obj__tick"
        onClick={onToggle}
        disabled={busy}
      >
        <CheckGlyph />
      </button>
      <button type="button" className="aq-obj__main" onClick={onOpen}>
        <span className="aq-obj__no">QUEST {pad2(index + 1)}</span>
        <span className="aq-obj__name">{slot.exercise.name}</span>
        <span className="aq-obj__meta">
          {slot.sets} × {slot.reps} · {slot.exercise.typeLabel}
          {slot.notes ? ` · ${slot.notes}` : ''}
        </span>
      </button>
      <span className="aq-obj__reward" aria-label={done ? '25 XP claimed' : 'Reward 25 XP'}>
        +25 XP
        <small>{done ? 'CLEARED' : 'REWARD'}</small>
      </span>
      {onRemove ? (
        <button type="button" className="aq-obj__remove" onClick={onRemove} disabled={busy} aria-label={`Remove ${slot.exercise.name} from this day`} title="Remove quest (you can undo)">
          <TrashIcon />
        </button>
      ) : null}
    </li>
  )
}

