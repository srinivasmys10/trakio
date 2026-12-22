import { useEffect, useId, useState, type FormEvent } from 'react'
import {
  signInWithEmail, signUpWithEmail, signInWithGoogle,
  takeAuthCallbackError, validateUsername,
} from '../lib/auth'

type AuthMode = 'signin' | 'signup'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ─── Small sub-components ─────────────────────────────────────────────────────

function InputField({
  label, type = 'text', value, onChange, placeholder, autoComplete,
  inputMode, autoCapitalize, autoCorrect, spellCheck,
}: {
  label: string
  type?: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoComplete?: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
  autoCapitalize?: string
  autoCorrect?: string
  spellCheck?: boolean
}) {
  const id = useId()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{
          background: 'var(--bg-input)',
          border: '1px solid var(--border-input)',
          borderRadius: 16,
          color: 'var(--text-primary)',
          fontSize: 16,
          padding: '11px 14px',
          fontFamily: 'inherit',
          width: '100%',
          boxSizing: 'border-box',
          transition: 'border-color 0.2s',
        }}
      />
    </div>
  )
}

function PrimaryButton({
  children, disabled, style = {},
}: {
  children: React.ReactNode
  disabled?: boolean
  style?: React.CSSProperties
}) {
  return (
    <button
      type="submit"
      disabled={disabled}
      style={{
        width: '100%',
        minHeight: 48,
        padding: '14px 20px',
        borderRadius: 999,
        fontSize: 14,
        fontWeight: 700,
        cursor: disabled ? 'not-allowed' : 'pointer',
        border: 'none',
        background: disabled
          ? 'color-mix(in srgb, var(--green) 25%, transparent)'
          : 'var(--green)',
        color: disabled ? 'var(--text-muted)' : 'var(--on-accent)',
        transition: 'background 0.2s, opacity 0.2s',
        fontFamily: 'inherit',
        letterSpacing: '0.02em',
        ...style,
      }}
    >
      {children}
    </button>
  )
}

// ─── Google button ────────────────────────────────────────────────────────────

function GoogleButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        width: '100%',
        minHeight: 48,
        padding: '14px 20px',
        borderRadius: 999,
        fontSize: 14,
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        border: '1px solid var(--border-input)',
        background: 'var(--bg-input)',
        color: 'var(--text-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        fontFamily: 'inherit',
        transition: 'background 0.2s, opacity 0.2s',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {/* Google "G" SVG */}
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#EA4335" d="M5.27 9.76A7.08 7.08 0 0 1 19.07 12c0 .68-.06 1.33-.18 1.96H12v-3.73h7.72A10.93 10.93 0 0 0 12 1.03 10.97 10.97 0 0 0 1.03 12c0 3.24 1.4 6.15 3.63 8.18L7.8 17A7.08 7.08 0 0 1 5.27 9.76z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77A6.52 6.52 0 0 1 12 19.1a7.09 7.09 0 0 1-6.7-4.77l-4.1 3.18A10.97 10.97 0 0 0 12 23z"/>
        <path fill="#4A90D9" d="M19.28 20.34A10.93 10.93 0 0 0 23 12c0-.65-.06-1.29-.18-1.9H12v3.73h7.89a7.26 7.26 0 0 1-2.6 4.51l3.57 2.77-.58-.77z"/>
        <path fill="#FBBC05" d="M5.3 14.33A7.08 7.08 0 0 1 4.93 12c0-.81.14-1.6.37-2.34L1.2 6.48A10.97 10.97 0 0 0 1.03 12c0 1.85.46 3.6 1.24 5.13l3.03-2.8z"/>
      </svg>
      Continue with Google
    </button>
  )
}

// ─── Divider ──────────────────────────────────────────────────────────────────

function Divider() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>or</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  )
}

// ─── Main AuthGate ────────────────────────────────────────────────────────────

export default function AuthGate() {
  const [mode,        setMode]        = useState<AuthMode>('signin')
  const [email,       setEmail]       = useState('')
  const [password,    setPassword]    = useState('')
  const [name,        setName]        = useState('')
  const [username,    setUsername]    = useState('')
  const [loading,     setLoading]     = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [successMsg,  setSuccessMsg]  = useState<string | null>(null)

  // Surface OAuth callback errors (?error=…) as a safe message, once.
  useEffect(() => {
    const callbackError = takeAuthCallbackError()
    if (callbackError) setError(callbackError)
  }, [])

  const busy = loading || googleLoading

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    setSuccessMsg(null)

    const trimmedEmail = email.trim()
    if (!trimmedEmail) { setError('Email is required'); return }
    if (!EMAIL_RE.test(trimmedEmail)) { setError('Enter a valid email address'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return }
    if (mode === 'signup' && username.trim()) {
      const usernameError = validateUsername(username)
      if (usernameError) { setError(usernameError); return }
    }

    setLoading(true)
    try {
      if (mode === 'signup') {
        const { needsEmailConfirmation } = await signUpWithEmail(
          trimmedEmail, password, name.trim() || undefined, username.trim() || undefined,
        )
        if (needsEmailConfirmation) {
          setSuccessMsg('Account created! Check your email to confirm, then sign in.')
          setMode('signin')
          setPassword('')
        } else {
          setSuccessMsg('Account created. Welcome!')
        }
      } else {
        await signInWithEmail(trimmedEmail, password)
      }
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : 'Could not sign in. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleGoogle = async () => {
    if (busy) return
    setError(null)
    setGoogleLoading(true)
    try {
      await signInWithGoogle() // redirects — page will reload on return
    } catch {
      setError('Google sign-in failed. Please try again or use email.')
      setGoogleLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100dvh',
      background: 'var(--bg)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
    }}>
      <main style={{
        width: '100%',
        maxWidth: 400,
        position: 'relative',
        zIndex: 1,
      }}>

        {/* Logo / branding */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, margin: '0 auto 14px' }}>🏃</div>
          <h1 className="display" style={{ fontSize: 40, lineHeight: 1.05, marginBottom: 8 }}>
            Trakio
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Workout planner · Marathon plan
          </p>
        </div>

        {/* Card */}
        <div style={{
          background: 'var(--surface)',
          borderRadius: 32,
          padding: '24px 22px 28px',
        }}>

          {/* Mode tabs */}
          <div role="tablist" aria-label="Authentication mode" style={{
            display: 'flex',
            background: 'var(--bg-input)',
            borderRadius: 999,
            padding: 4,
            marginBottom: 22,
          }}>
            {(['signin', 'signup'] as AuthMode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => { setMode(m); setError(null); setSuccessMsg(null) }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  padding: '11px 0',
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: 'none',
                  background: mode === m ? 'var(--green)' : 'transparent',
                  color: mode === m ? 'var(--on-accent)' : 'var(--text-secondary)',
                  transition: 'background 0.2s, color 0.2s',
                  fontFamily: 'inherit',
                }}
              >
                {m === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            ))}
          </div>

          {/* Google button */}
          <div style={{ marginBottom: 16 }}>
            <GoogleButton onClick={handleGoogle} disabled={busy} />
            {googleLoading && (
              <p role="status" style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', marginTop: 8 }}>
                Redirecting to Google…
              </p>
            )}
          </div>

          <Divider />

          {/* Email/password form */}
          <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 16 }}>

            {mode === 'signup' && (
              <InputField
                label="Display Name (optional)"
                value={name}
                onChange={setName}
                placeholder="e.g. Alex"
                autoComplete="name"
                autoCapitalize="words"
              />
            )}

            {mode === 'signup' && (
              <InputField
                label="Username (optional)"
                value={username}
                onChange={setUsername}
                placeholder="e.g. alex_runs (letters, numbers, _)"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            )}

            <InputField
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />

            <InputField
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              autoCapitalize="none"
            />

            {/* Error / success messages */}
            {error && (
              <div role="alert" style={{
                background: 'color-mix(in srgb, var(--red) 12%, transparent)',
                border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)',
                borderRadius: 18,
                padding: '12px 16px',
                fontSize: 13,
                color: 'var(--red)',
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
              }}>
                <span aria-hidden="true" style={{ flexShrink: 0 }}>⚠</span>
                {error}
              </div>
            )}

            {successMsg && (
              <div role="status" style={{
                background: 'color-mix(in srgb, var(--green) 12%, transparent)',
                border: '1px solid color-mix(in srgb, var(--green) 30%, transparent)',
                borderRadius: 18,
                padding: '12px 16px',
                fontSize: 13,
                color: 'var(--green)',
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
              }}>
                <span aria-hidden="true"><span className="check-mark" /></span>
                {successMsg}
              </div>
            )}

            <PrimaryButton disabled={busy} style={{ marginTop: 4 }}>
              {loading
                ? (mode === 'signup' ? 'Creating account…' : 'Signing in…')
                : (mode === 'signup' ? 'Create Account' : 'Sign In')}
            </PrimaryButton>
          </form>

          {/* Security footnote */}
          <p style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', marginTop: 18, lineHeight: 1.5 }}>
            Passwords are hashed by Supabase Auth. Your raw password is never stored.
          </p>
        </div>
      </main>
    </div>
  )
}
