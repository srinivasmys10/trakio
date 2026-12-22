import { describe, expect, it } from 'vitest'
import { mapAuthCallbackError, mapAuthError } from './authErrors'

describe('mapAuthError', () => {
  it('never leaks raw sign-in errors', () => {
    const raw = { message: 'relation "user_profiles" does not exist', status: 400 }
    const msg = mapAuthError(raw, 'signin')
    expect(msg).toBe('Invalid email or password.')
    expect(msg).not.toContain('user_profiles')
  })

  it('maps unconfirmed email and rate limits on sign in', () => {
    expect(mapAuthError({ message: 'Email not confirmed' }, 'signin'))
      .toMatch(/confirm your email/i)
    expect(mapAuthError({ message: 'Rate limit exceeded' }, 'signin'))
      .toMatch(/Too many attempts/i)
    expect(mapAuthError({ message: 'whatever', status: 429 }, 'signin'))
      .toMatch(/Too many attempts/i)
  })

  it('uses generic sign-up errors except captcha', () => {
    expect(mapAuthError({ message: 'captcha failed' }, 'signup')).toMatch(/verification/i)
    expect(mapAuthError({ message: 'duplicate key value' }, 'signup'))
      .toMatch(/Could not create account/i)
    expect(mapAuthError(null, 'signup')).toMatch(/Could not create account/i)
  })

  it('maps duplicate username and falls back safely', () => {
    expect(mapAuthError({ code: '23505' }, 'generic')).toMatch(/already taken/i)
    expect(mapAuthError(new Error('internal stack trace'), 'generic'))
      .toBe('Something went wrong. Please try again.')
  })

  it('maps OAuth callback errors', () => {
    expect(mapAuthCallbackError(null, null)).toBeNull()
    expect(mapAuthCallbackError('access_denied', 'User denied')).toBe('Sign-in was cancelled.')
    expect(mapAuthCallbackError('server_error', 'secret scanner detail'))
      .toBe('Sign-in could not be completed. Please try again.')
  })
})
