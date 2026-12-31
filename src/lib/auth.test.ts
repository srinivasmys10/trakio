import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isAppError } from './errors'

const { authMock, rpcMock, supabaseMock } = vi.hoisted(() => {
  const authMock = {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    signInWithOAuth: vi.fn(),
    signOut: vi.fn(),
  }
  const rpcMock = vi.fn()
  return {
    authMock,
    rpcMock,
    supabaseMock: { auth: authMock, rpc: rpcMock },
  }
})

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://project.supabase.co',
}))

async function loadAuth() {
  vi.resetModules()
  return import('./auth')
}

beforeEach(() => {
  vi.resetAllMocks()
  authMock.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
})

describe('getSessionUser', () => {
  it('returns the mapped user from a session and null when signed out', async () => {
    const { getSessionUser } = await loadAuth()
    authMock.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', email: 'a@b.c', user_metadata: { full_name: 'Alex' }, app_metadata: {} } } },
      error: null,
    })
    await expect(getSessionUser()).resolves.toMatchObject({ id: 'u1', name: 'Alex', email: 'a@b.c' })

    authMock.getSession.mockResolvedValueOnce({ data: { session: null }, error: null })
    await expect(getSessionUser()).resolves.toBeNull()
  })

  it('throws a safe AppError when the session cannot be read', async () => {
    const { getSessionUser } = await loadAuth()
    authMock.getSession.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 500, message: 'relation "auth.sessions" does not exist' },
    })
    const error = await getSessionUser().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).not.toContain('relation')
  })
})

describe('getStoredSessionUser', () => {
  function makeStorage(): Storage {
    const store = new Map<string, string>()
    return {
      get length() { return store.size },
      clear: () => store.clear(),
      getItem: (k) => store.get(k) ?? null,
      key: (i) => [...store.keys()][i] ?? null,
      removeItem: (k) => { store.delete(k) },
      setItem: (k, v) => { store.set(k, v) },
    }
  }
  const future = Math.floor(Date.now() / 1000) + 3600
  const session = {
    access_token: 'token',
    refresh_token: 'refresh',
    expires_at: future,
    user: {
      id: 'stored-1',
      email: 'stored@example.com',
      user_metadata: { full_name: 'Stored User' },
      app_metadata: { provider: 'google' },
    },
  }

  it('reads an unexpired persisted session synchronously', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem('sb-project-auth-token', JSON.stringify(session))
    const { getStoredSessionUser } = await loadAuth()
    expect(getStoredSessionUser()).toEqual({
      id: 'stored-1',
      email: 'stored@example.com',
      name: 'Stored User',
      avatarUrl: undefined,
      provider: 'google',
    })
    vi.unstubAllGlobals()
  })

  it('ignores expired, malformed, and missing sessions', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    const { getStoredSessionUser } = await loadAuth()
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', '{not json')
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 10 }))
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ ...session, user: { email: 'no-id@example.com' } }))
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ ...session, refresh_token: undefined }))
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ ...session, access_token: '' }))
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ ...session, expires_at: String(future) }))
    expect(getStoredSessionUser()).toBeNull()

    localStorage.setItem('sb-project-auth-token', JSON.stringify({ user: session.user }))
    expect(getStoredSessionUser()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('lets getAuthUserId use the stored session without calling getSession', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem('sb-project-auth-token', JSON.stringify(session))
    const { getAuthUserId } = await loadAuth()
    await expect(getAuthUserId()).resolves.toBe('stored-1')
    expect(authMock.getSession).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('keeps the cached id in sync after the stored-session fast path', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem('sb-project-auth-token', JSON.stringify(session))
    let authCallback: ((event: string, session: { user: { id: string } } | null) => void) | undefined
    authMock.onAuthStateChange.mockImplementation(
      (cb: (event: string, session: { user: { id: string } } | null) => void) => {
        authCallback = cb
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      },
    )

    const { getAuthUserId } = await loadAuth()
    await expect(getAuthUserId()).resolves.toBe('stored-1')
    expect(authMock.onAuthStateChange).toHaveBeenCalledTimes(1)

    authCallback?.('SIGNED_OUT', null)
    authCallback?.('SIGNED_IN', { user: { id: 'next-user' } })
    await expect(getAuthUserId()).resolves.toBe('next-user')
    expect(authMock.onAuthStateChange).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})

describe('getAuthUserId', () => {
  it('returns and caches the session user id', async () => {
    const { getAuthUserId } = await loadAuth()
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1' } } },
      error: null,
    })
    await expect(getAuthUserId()).resolves.toBe('user-1')
    await expect(getAuthUserId()).resolves.toBe('user-1')
    expect(authMock.getSession).toHaveBeenCalledTimes(1)
  })

  it('throws not-authenticated when there is no session', async () => {
    const { getAuthUserId } = await loadAuth()
    authMock.getSession.mockResolvedValueOnce({ data: { session: null }, error: null })
    const error = await getAuthUserId().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as { code?: string }).code).toBe('not-authenticated')
  })

  it('maps session errors safely and recovers on the next call', async () => {
    const { getAuthUserId } = await loadAuth()
    authMock.getSession
      .mockResolvedValueOnce({
        data: { session: null },
        error: { status: 503, message: 'relation "sessions" does not exist' },
      })
      .mockResolvedValueOnce({
        data: { session: { user: { id: 'user-2' } } },
        error: null,
      })

    const error = await getAuthUserId().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).not.toContain('relation')

    await expect(getAuthUserId()).resolves.toBe('user-2')
    expect(authMock.getSession).toHaveBeenCalledTimes(2)
  })
})

describe('getCurrentUser', () => {
  it('maps getUser errors safely', async () => {
    const { getCurrentUser } = await loadAuth()
    authMock.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 401, message: 'JWT expired' },
    })
    const error = await getCurrentUser().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toMatch(/session has expired/i)
  })
})

describe('getAccessToken', () => {
  it('returns the current bearer token or empty values when signed out', async () => {
    const { getAccessToken, getAuthHeader } = await loadAuth()
    authMock.getSession.mockResolvedValue({
      data: { session: { user: { id: 'u1' }, access_token: 'token-123' } },
      error: null,
    })
    await expect(getAccessToken()).resolves.toBe('token-123')
    await expect(getAuthHeader()).resolves.toEqual({ Authorization: 'Bearer token-123' })

    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null })
    await expect(getAccessToken()).resolves.toBeNull()
    await expect(getAuthHeader()).resolves.toEqual({})
  })

  it('maps session errors safely', async () => {
    const { getAccessToken } = await loadAuth()
    authMock.getSession.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 500, message: 'relation "sessions" does not exist' },
    })
    const error = await getAccessToken().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).not.toContain('relation')
  })
})

describe('email sign-in', () => {
  it('normalizes the email and maps the auth user', async () => {
    const { signInWithEmail } = await loadAuth()
    authMock.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: 'u9',
          email: 'alex@example.com',
          user_metadata: { full_name: 'Alex' },
          app_metadata: { provider: 'email' },
        },
      },
      error: null,
    })
    await expect(signInWithEmail('  Alex@Example.com ', 'secret')).resolves.toEqual({
      id: 'u9',
      email: 'alex@example.com',
      name: 'Alex',
      avatarUrl: undefined,
      provider: 'email',
    })
    expect(authMock.signInWithPassword).toHaveBeenCalledWith({
      email: 'alex@example.com',
      password: 'secret',
    })
  })
})

describe('email sign-up', () => {
  it('blocks a taken username via preflight without calling Auth signUp', async () => {
    const { signUpWithEmail } = await loadAuth()
    rpcMock.mockResolvedValueOnce({ data: false, error: null })
    await expect(signUpWithEmail('new@example.com', 'secret', 'New', 'Taken_Name')).rejects.toThrow(
      'That username is already taken. Please choose another.',
    )
    expect(rpcMock).toHaveBeenCalledWith('is_username_available', { p_username: 'taken_name' })
    expect(authMock.signUp).not.toHaveBeenCalled()
  })

  it('proceeds when preflight is unavailable and maps a wrapped trigger duplicate', async () => {
    const { signUpWithEmail } = await loadAuth()
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'temporary network error' } })
    authMock.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { status: 500, message: 'Database error saving new user' },
    })
    await expect(signUpWithEmail('new@example.com', 'secret', 'New', 'Taken_Name')).rejects.toThrow(
      'That username is already taken. Please choose another.',
    )
    expect(authMock.signUp).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: 'secret',
      options: { data: { full_name: 'New', username: 'taken_name' } },
    })
  })

  it('returns the mapped user and confirmation state on success', async () => {
    const { signUpWithEmail } = await loadAuth()
    rpcMock.mockResolvedValueOnce({ data: true, error: null })
    authMock.signUp.mockResolvedValueOnce({
      data: { user: { id: 'u1', email: 'new@example.com', user_metadata: {}, app_metadata: {} }, session: null },
      error: null,
    })
    await expect(signUpWithEmail('new@example.com', 'secret', 'New', 'Free_Name')).resolves.toMatchObject({
      user: { id: 'u1', email: 'new@example.com' },
      needsEmailConfirmation: true,
    })
  })
})

describe('signOut', () => {
  function makeStorage(): Storage {
    const store = new Map<string, string>()
    return {
      get length() { return store.size },
      clear: () => store.clear(),
      getItem: (k) => store.get(k) ?? null,
      key: (i) => [...store.keys()][i] ?? null,
      removeItem: (k) => { store.delete(k) },
      setItem: (k, v) => { store.set(k, v) },
    }
  }

  it('clears local user data and the persisted session even if the network sign-out fails', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    const future = Math.floor(Date.now() / 1000) + 3600
    localStorage.setItem('sb-project-auth-token', JSON.stringify({
      access_token: 'a', refresh_token: 'r', expires_at: future, user: { id: 'stored-1' },
    }))
    localStorage.setItem('trakio_exercise_favourites_v1', '[1]')
    const { signOut, getStoredSessionUser } = await loadAuth()
    expect(getStoredSessionUser()).toMatchObject({ id: 'stored-1' })
    authMock.signOut.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(signOut()).rejects.toThrow('Something went wrong. Please try again.')
    expect(localStorage.getItem('trakio_exercise_favourites_v1')).toBeNull()
    expect(localStorage.getItem('sb-project-auth-token')).toBeNull()
    expect(getStoredSessionUser()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('clears the persisted session after a successful network sign-out too', async () => {
    vi.stubGlobal('localStorage', makeStorage())
    const future = Math.floor(Date.now() / 1000) + 3600
    localStorage.setItem('sb-project-auth-token', JSON.stringify({
      access_token: 'a', refresh_token: 'r', expires_at: future, user: { id: 'stored-1' },
    }))
    const { signOut, getStoredSessionUser } = await loadAuth()
    authMock.signOut.mockResolvedValueOnce({ error: null })
    await signOut()
    expect(localStorage.getItem('sb-project-auth-token')).toBeNull()
    expect(getStoredSessionUser()).toBeNull()
    vi.unstubAllGlobals()
  })
})
