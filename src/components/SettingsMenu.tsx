import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import type { FeatureRequest } from '../lib/featureRequests'
import { readReplayFullscreen, writeReplayFullscreen } from '../lib/deviceSettings'
import RequestFeatureDialog from '../features/features/RequestFeatureDialog'
import { useToast } from './toastContext'
import Icon from './Icon'
import DeleteAccountDialog from './DeleteAccountDialog'

// ─── Settings menu (header) ──────────────────────────────────────────────────
// A reusable, accessible place for device-local settings and the Features &
// changelog page (kept out of the primary navigation). Replay controls the
// replay display preference; future settings can add their own section here.
// Opening focuses the panel, Escape closes and returns focus to the trigger,
// and an outside click closes it without stealing focus.

export default function SettingsMenu() {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [requestOpen, setRequestOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [replayFullscreen, setReplayFullscreen] = useState(readReplayFullscreen)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const toggleRef = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const replayHeadingId = useId()
  const featuresHeadingId = useId()
  const toolsHeadingId = useId()
  const accountHeadingId = useId()
  const toggleDescId = useId()

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) buttonRef.current?.focus()
  }, [])

  const openMenu = useCallback(() => setOpen(true), [])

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

  // Move focus into the panel when it opens.
  useEffect(() => {
    if (open) toggleRef.current?.focus()
  }, [open])

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (open) toggleRef.current?.focus()
    else openMenu()
  }

  const onReplayFullscreenChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.checked
    setReplayFullscreen(next)
    writeReplayFullscreen(next)
  }

  const openRequestFeature = () => {
    close(false)
    setRequestOpen(true)
  }

  const returnToSettings = () => {
    setRequestOpen(false)
    requestAnimationFrame(() => buttonRef.current?.focus())
  }

  const openDeleteAccount = () => {
    close(false)
    setDeleteOpen(true)
  }

  const handleRequestSubmitted = (request: FeatureRequest) => {
    returnToSettings()
    toast({
      title: 'Feature request sent',
      description: `“${request.body.length > 60 ? `${request.body.slice(0, 57)}…` : request.body}” is now listed on the Features page.`,
      tone: 'success',
    })
  }

  return (
    <div ref={rootRef} className="settings-menu">
      <button
        ref={buttonRef}
        type="button"
        className="settings-menu__button"
        aria-label="Settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title="Settings"
        onClick={() => { if (open) close(false); else openMenu() }}
        onKeyDown={onTriggerKeyDown}
      >
        <Icon name="settings" size={18} />
      </button>
      {open ? (
        <div
          id={panelId}
          className="settings-menu__panel"
          role="dialog"
          aria-label="Settings"
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null
            if (next && !rootRef.current?.contains(next)) close(false)
          }}
        >
          <div className="settings-menu__head">
            <h2 className="settings-menu__title">Settings</h2>
            <button
              type="button"
              className="settings-menu__close"
              aria-label="Close settings"
              onClick={() => close(true)}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          <section className="settings-menu__section" aria-labelledby={replayHeadingId}>
            <h3 id={replayHeadingId} className="settings-menu__section-title">Replay</h3>
            <label className="settings-menu__row">
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Play replay full screen</span>
                <span id={toggleDescId} className="settings-menu__row-desc">
                  Pressing Play on a run’s route replay fills the screen. The replay bar still has a full-screen button.
                </span>
              </span>
              <input
                ref={toggleRef}
                type="checkbox"
                role="switch"
                className="settings-menu__switch"
                checked={replayFullscreen}
                aria-describedby={toggleDescId}
                onChange={onReplayFullscreenChange}
              />
            </label>
          </section>
          <section className="settings-menu__section" aria-labelledby={featuresHeadingId}>
            <h3 id={featuresHeadingId} className="settings-menu__section-title">Features</h3>
            <button
              type="button"
              className="settings-menu__action"
              aria-haspopup="dialog"
              onClick={openRequestFeature}
            >
              <Icon name="spark" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Request a feature</span>
                <span className="settings-menu__row-desc">
                  Tell us what you’d like Trakio to do next.
                </span>
              </span>
            </button>
            <Link to="/features" className="settings-menu__link" onClick={() => close(false)}>
              <Icon name="features" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">{'Features & changelog'}</span>
                <span className="settings-menu__row-desc">
                  See what’s shipped and what others have asked for.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
          </section>
          <section className="settings-menu__section" aria-labelledby={toolsHeadingId}>
            <h3 id={toolsHeadingId} className="settings-menu__section-title">Tools &amp; data</h3>
            <Link to="/tools" className="settings-menu__link" onClick={() => close(false)}>
              <Icon name="target" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Calculators</span>
                <span className="settings-menu__row-desc">
                  1RM, plates, warm-ups, RPE, BMI and strength scores.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
            <Link to="/strength" className="settings-menu__link" onClick={() => close(false)}>
              <Icon name="workout" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Strength workouts</span>
                <span className="settings-menu__row-desc">
                  Log sets, track PRs and follow progression suggestions.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
            <Link to="/body" className="settings-menu__link" onClick={() => close(false)}>
              <Icon name="user" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Body measurements</span>
                <span className="settings-menu__row-desc">
                  Track bodyweight and tape measurements over time.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
            <Link to="/settings/data" className="settings-menu__link" onClick={() => close(false)}>
              <Icon name="download" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Export my data</span>
                <span className="settings-menu__row-desc">
                  Download a readable JSON backup created on this device.
                </span>
              </span>
              <Icon name="chevron-right" size={16} />
            </Link>
          </section>
          <section className="settings-menu__section" aria-labelledby={accountHeadingId}>
            <h3 id={accountHeadingId} className="settings-menu__section-title">Account</h3>
            <button
              type="button"
              className="settings-menu__action settings-menu__action--danger"
              aria-haspopup="dialog"
              onClick={openDeleteAccount}
            >
              <Icon name="trash" size={18} />
              <span className="settings-menu__row-text">
                <span className="settings-menu__row-title">Delete account</span>
                <span className="settings-menu__row-desc">
                  Permanently remove your account and synced data.
                </span>
              </span>
            </button>
          </section>
          <p className="settings-menu__note">Saved on this device.</p>
        </div>
      ) : null}
      <RequestFeatureDialog
        open={requestOpen}
        onClose={returnToSettings}
        onSubmitted={handleRequestSubmitted}
      />
      <DeleteAccountDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </div>
  )
}
