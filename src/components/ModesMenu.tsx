import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MODES } from '../modes/registry'

/**
 * Header button listing every mode. Opening a mode from here is a visit only;
 * use “Make default” inside a mode to make Trakio open in it.
 */
export default function ModesMenu() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="modes-menu">
      <button
        ref={buttonRef}
        type="button"
        className="modes-menu__button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(value => !value)}
      >
        <span aria-hidden="true" className="emoji">🎛</span>
        <span className="modes-menu__label">Modes</span>
      </button>
      {open ? (
        <div id={menuId} role="menu" aria-label="Modes" className="modes-menu__list">
          {MODES.map(mode => (
            <button
              key={mode.id}
              type="button"
              role="menuitem"
              className="modes-menu__item"
              onClick={() => { setOpen(false); navigate(mode.base) }}
            >
              <span aria-hidden="true" className="emoji modes-menu__icon">{mode.icon}</span>
              <span>
                <b>{mode.label}</b>
                <small>{mode.tagline}</small>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
