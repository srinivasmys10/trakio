import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { MODES } from '../modes/registry'
import { menuNavigationIndex, menuTypeaheadIndex } from './modesMenuKeys'
import Icon from './Icon'

const TYPEAHEAD_RESET_MS = 700

/**
 * Header button listing every mode. Opening a mode from here is a visit only;
 * use “Make default” inside a mode to make Trakio open in it.
 *
 * Keyboard: ArrowDown/ArrowUp open and move through items (wrapping), Home/End
 * jump to the ends, typing jumps to a mode label, Escape or Tab closes and
 * returns focus to the trigger. The open menu uses a roving tabIndex so Tab
 * does not have to step through all 17 modes.
 */
export default function ModesMenu({ variant = 'top' }: { variant?: 'top' | 'dock' }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const navigate = useNavigate()
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const typeahead = useRef({ buffer: '', at: 0 })

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    typeahead.current = { buffer: '', at: 0 }
    if (restoreFocus) buttonRef.current?.focus()
  }, [])

  const focusItem = useCallback((index: number) => {
    if (MODES.length === 0) return
    const next = Math.min(Math.max(0, index), MODES.length - 1)
    setActiveIndex(next)
    itemRefs.current[next]?.focus()
  }, [])

  const openMenu = useCallback((index = 0) => {
    setActiveIndex(index)
    setOpen(true)
  }, [])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false)
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  // Focus the active item after opening or moving with the keyboard.
  useEffect(() => {
    if (!open) return
    itemRefs.current[Math.min(activeIndex, MODES.length - 1)]?.focus()
  }, [open, activeIndex])

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!open) {
      openMenu(event.key === 'ArrowDown' ? 0 : MODES.length - 1)
      return
    }
    const target = menuNavigationIndex(event.key, activeIndex, MODES.length)
    if (target !== null) focusItem(target)
  }

  const onItemKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'Tab') {
      event.preventDefault()
      close(true)
      return
    }
    const target = menuNavigationIndex(event.key, index, MODES.length)
    if (target !== null) {
      event.preventDefault()
      focusItem(target)
      return
    }
    if (
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault()
      const now = event.timeStamp
      const previous = typeahead.current
      const buffer = now - previous.at > TYPEAHEAD_RESET_MS ? event.key : previous.buffer + event.key
      typeahead.current = { buffer, at: now }
      const match = menuTypeaheadIndex(MODES.map(mode => mode.label), buffer, index)
      if (match >= 0) focusItem(match)
    }
  }

  return (
    <div ref={rootRef} className="modes-menu">
      <button
        ref={buttonRef}
        type="button"
        className={`modes-menu__button modes-menu__button--${variant}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => { if (open) close(false); else openMenu(0) }}
        onKeyDown={onTriggerKeyDown}
      >
        <Icon name="modes" size={variant === 'dock' ? 21 : 18} />
        <span className="modes-menu__label">Modes</span>
      </button>
      {open ? (
        <div id={menuId} role="menu" aria-label="Modes" className="modes-menu__list">
          {MODES.map((mode, index) => (
            <button
              key={mode.id}
              ref={(element) => { itemRefs.current[index] = element }}
              type="button"
              role="menuitem"
              tabIndex={index === activeIndex ? 0 : -1}
              className="modes-menu__item"
              onKeyDown={(event) => onItemKeyDown(event, index)}
              onFocus={() => setActiveIndex(index)}
              onClick={() => { close(false); navigate(mode.base) }}
            >
              <span aria-hidden="true" className="modes-menu__icon"><Icon name="spark" size={16} /></span>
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
