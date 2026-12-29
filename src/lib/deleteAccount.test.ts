import { beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authMock, cleanupMock, clearLocalMock } = vi.hoisted(() => ({
  supabaseMock: { rpc: vi.fn() },
  authMock: {
    getAuthUserId: vi.fn(),
    getStoredSessionUser: vi.fn(),
    clearStoredSession: vi.fn(),
  },
  cleanupMock: vi.fn(),
  clearLocalMock: vi.fn(),
}))

vi.mock('./supabase', () => ({ supabase: supabaseMock }))
vi.mock('./auth', () => ({
  getAuthUserId: authMock.getAuthUserId,
  getStoredSessionUser: authMock.getStoredSessionUser,
}))
vi.mock('./accountCleanup', () => ({ clearAccountLocalState: cleanupMock }))
vi.mock('./localStore', () => ({ clearLocalUserData: clearLocalMock }))
vi.mock('./backend/supabase/auth', () => ({ supabaseAuthGateway: { clearStoredSession: authMock.clearStoredSession } }))

import { deleteAccount } from './deleteAccount'

beforeEach(() => {
  vi.resetAllMocks()
  authMock.getAuthUserId.mockResolvedValue('user-1')
  authMock.getStoredSessionUser.mockReturnValue({ id: 'user-1' })
  cleanupMock.mockResolvedValue(undefined)
  supabaseMock.rpc.mockResolvedValue({ error: null })
})

describe('deleteAccount', () => {
  it('deletes the server account then clears the session and local data', async () => {
    await deleteAccount()
    expect(supabaseMock.rpc).toHaveBeenCalledWith('delete_my_account')
    expect(authMock.clearStoredSession).toHaveBeenCalled()
    expect(clearLocalMock).toHaveBeenCalled()
    expect(cleanupMock).toHaveBeenCalledWith('user-1')
    const rpcOrder = supabaseMock.rpc.mock.invocationCallOrder[0]
    const clearOrder = clearLocalMock.mock.invocationCallOrder[0]
    expect(clearOrder).toBeGreaterThan(rpcOrder)
  })

  it('does not wipe local data or pretend success when the server rejects deletion', async () => {
    supabaseMock.rpc.mockResolvedValue({ error: { message: 'permission denied', code: '42501' } })
    await expect(deleteAccount()).rejects.toMatchObject({
      message: expect.stringContaining('Could not delete your account'),
    })
    expect(authMock.clearStoredSession).not.toHaveBeenCalled()
    expect(clearLocalMock).not.toHaveBeenCalled()
    expect(cleanupMock).not.toHaveBeenCalled()
  })
})
