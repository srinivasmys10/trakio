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

  it('maps duplicate-username sign-up errors including wrapped trigger failures', () => {
    expect(mapAuthError({ message: 'captcha failed' }, 'signup')).toMatch(/verification/i)
    expect(mapAuthError({ message: 'duplicate key value violates unique constraint "user_profiles_username_lower_key"' }, 'signup'))
      .toMatch(/username is already taken/i)
    expect(mapAuthError({ code: '23505' }, 'signup')).toMatch(/username is already taken/i)
    expect(mapAuthError({ message: 'Database error saving new user', status: 500 }, 'signup'))
      .toMatch(/username is already taken/i)
    expect(mapAuthError({ message: 'Rate limit exceeded' }, 'signup'))
      .toMatch(/Too many attempts/i)
    expect(mapAuthError(null, 'signup')).toMatch(/Could not create account/i)
    expect(mapAuthError({ message: 'network down' }, 'signup')).toMatch(/Could not create account/i)
  })

  it('maps duplicate username and falls back safely outside signup', () => {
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
