// ─── Auth error mapping (pure, unit-testable) ─────────────────────────────────
// Never surface raw Supabase/Postgres errors to users: they leak schema details
// and act as account-enumeration oracles.

interface ErrorLike {
  message?: string
  code?: string
  status?: number
}

const GENERIC_SIGN_IN = 'Invalid email or password.'
const GENERIC_SIGN_UP = 'Could not create account. Check your details, or sign in if you already have an account.'

export function mapAuthError(err: unknown, context: 'signin' | 'signup' | 'google' | 'generic'): string {
  const e = (err ?? {}) as ErrorLike
  const msg = (e.message ?? '').toLowerCase()
  const code = (e.code ?? '').toLowerCase()

  if (context === 'signup') {
    if (msg.includes('captcha')) return 'Bot verification failed. Please try again.'
    return GENERIC_SIGN_UP
  }
  if (context === 'signin') {
    if (msg.includes('email not confirmed')) return 'Please confirm your email address before signing in.'
    if (msg.includes('rate limit') || e.status === 429) return 'Too many attempts. Please wait a moment and try again.'
    return GENERIC_SIGN_IN
  }
  if (context === 'google') {
    return 'Google sign-in failed. Please try again or use email.'
  }
  if (code === '23505' || msg.includes('duplicate key')) {
    return 'That username is already taken. Please choose another.'
  }
  return 'Something went wrong. Please try again.'
}

/** Turn a Supabase OAuth callback error query param into a safe message. */
export function mapAuthCallbackError(error: string | null, description: string | null): string | null {
  if (!error) return null
  const detail = `${error} ${description ?? ''}`.toLowerCase()
  if (detail.includes('access_denied')) return 'Sign-in was cancelled.'
  return 'Sign-in could not be completed. Please try again.'
}
