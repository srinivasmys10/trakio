import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { UserMenuProps } from '../types'
import { safeAvatarUrl } from '../lib/mappers'
import type { FeatureRequest } from '../lib/featureRequests'
import { useToast } from './toastContext'
import RequestFeatureDialog from '../features/features/RequestFeatureDialog'

/** Renders the first letter of a name or email as a fallback avatar */
function Avatar({ user }: { user: UserMenuProps['user'] }) {
  const initials = (user.name ?? user.email ?? '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const safeUrl = safeAvatarUrl(user.avatarUrl)

  if (safeUrl) {
    return (
      <img
        src={safeUrl}
        alt=""
        referrerPolicy="no-referrer"
        style={{
          width: 42, height: 42, borderRadius: '50%',
          border: '2px solid var(--green)',
          objectFit: 'cover',
        }}
      />
    )
  }

  return (
    <div aria-hidden="true" style={{
      width: 42, height: 42, borderRadius: '50%',
      background: 'var(--green)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 14, fontWeight: 800, color: 'var(--on-accent)',
      border: 'none',
      flexShrink: 0,
    }}>
      {initials}
    </div>
  )
}

export default function UserMenu({ user, onSignOut }: UserMenuProps) {
  const navigate     = useNavigate()
  const toast        = useToast()
  const [open,          setOpen]          = useState(false)
  const [signingOut,    setSigningOut]    = useState(false)
  const [signOutError,  setSignOutError]  = useState<string | null>(null)
  const [requestOpen,   setRequestOpen]   = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef    = useRef<HTMLButtonElement>(null)
  const requestRef   = useRef<HTMLButtonElement>(null)
  const signOutRef   = useRef<HTMLButtonElement>(null)

  // Close on outside click or Escape; focus returns to the trigger on Escape.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    requestRef.current?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const openRequestFeature = () => {
    setOpen(false)
    setRequestOpen(true)
  }

  const closeRequestFeature = () => {
    setRequestOpen(false)
    requestAnimationFrame(() => buttonRef.current?.focus())
  }

  const handleRequestSubmitted = (request: FeatureRequest) => {
    setRequestOpen(false)
    toast({
      title: 'Feature request sent',
      description: `“${request.body.length > 60 ? `${request.body.slice(0, 57)}…` : request.body}” is now listed in Features.`,
      tone: 'success',
    })
    navigate('/features?tab=requests')
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    setSignOutError(null)
    try {
      await onSignOut()
      setOpen(false)
    } catch (err: unknown) {
      setSignOutError(err instanceof Error && err.message ? err.message : 'Could not sign out. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }

  const displayName = user.name ?? user.email ?? 'User'
  const providerIcon = user.provider === 'google' ? '🌐' : '✉️'

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      {/* Avatar button */}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          background: 'none', border: 'none', padding: 0,
          cursor: 'pointer', display: 'flex', alignItems: 'center',
          gap: 6, borderRadius: 20, minWidth: 44, minHeight: 44,
          justifyContent: 'center',
        }}
        aria-label="User menu"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar user={user} />
        <span aria-hidden="true" style={{
          fontSize: 10, color: open ? 'var(--text-secondary)' : 'var(--text-muted)',
          transition: 'color 0.2s',
        }}>
          {open ? '▲' : '▼'}
        </span>
      </button>

      {/* Dropdown */}
      {open && (
        <div role="menu" aria-label="User menu" style={{
          position: 'absolute', top: 'calc(100% + 10px)', right: 0,
          width: 220,
          background: 'var(--bg-dropdown)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          boxShadow: 'var(--shadow)',
          zIndex: 200,
          overflow: 'hidden',
          animation: 'fadeIn 0.15s ease',
        }}>
          {/* User info */}
          <div style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--border)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <Avatar user={user} />
              <div style={{ minWidth: 0 }}>
                <div style={{
                  fontSize: 13, fontWeight: 700, color: 'var(--text-primary)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {displayName}
                </div>
                {user.name && user.email && (
                  <div style={{
                    fontSize: 11, color: 'var(--text-muted)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {user.email}
                  </div>
                )}
              </div>
            </div>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              background: 'var(--surface-hover)',
              border: '1px solid var(--border)',
              borderRadius: 5, padding: '2px 8px',
              fontSize: 10, color: 'var(--text-muted)', fontWeight: 600,
            }}>
              <span aria-hidden="true" className="emoji">{providerIcon}</span> {user.provider === 'google' ? 'Google' : 'Email'} account
            </div>
          </div>

          {signOutError && (
            <div role="alert" style={{ padding: '8px 16px', fontSize: 11, color: 'var(--red)' }}>
              {signOutError}
            </div>
          )}

          {/* Request feature */}
          <button
            ref={requestRef}
            type="button"
            role="menuitem"
            aria-haspopup="dialog"
            onClick={openRequestFeature}
            style={{
              width: '100%', minHeight: 44, padding: '12px 16px',
              background: 'transparent',
              border: 'none',
              borderBottom: '1px solid var(--border)',
              color: 'var(--text-primary)',
              fontSize: 13, fontWeight: 600,
              cursor: 'pointer',
              textAlign: 'left',
              display: 'flex', alignItems: 'center', gap: 8,
              fontFamily: 'inherit',
            }}
          >
            <span aria-hidden="true" style={{ fontSize: 16 }}>💡</span>
            Request Feature
          </button>

          {/* Sign out */}
          <button
            ref={signOutRef}
            type="button"
            role="menuitem"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            style={{
              width: '100%', minHeight: 44, padding: '12px 16px',
              background: 'transparent',
              border: 'none',
              color: signingOut ? 'var(--text-muted)' : 'var(--red)',
              fontSize: 13, fontWeight: 600,
              cursor: signingOut ? 'not-allowed' : 'pointer',
              textAlign: 'left',
              display: 'flex', alignItems: 'center', gap: 8,
              fontFamily: 'inherit',
            }}
          >
            <span aria-hidden="true" style={{ fontSize: 16 }}>↩</span>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}

      <RequestFeatureDialog
        open={requestOpen}
        onClose={closeRequestFeature}
        onSubmitted={handleRequestSubmitted}
      />
    </div>
  )
}
