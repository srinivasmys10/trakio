// ─── Backend-neutral auth contract ────────────────────────────────────────────
// `src/lib/auth.ts` is the app-facing auth module; it talks to this gateway so
// a future API/auth provider can replace Supabase without changing screens.

export interface BackendAuthUser {
  id: string
  email?: string | null
  user_metadata?: Record<string, unknown>
  app_metadata?: Record<string, unknown>
}

export interface BackendAuthSession {
  user: BackendAuthUser
  accessToken: string
}

export interface SignUpAuthInput {
  email: string
  password: string
  metadata: Record<string, unknown>
}

export interface SignUpAuthResult {
  user: BackendAuthUser | null
  hasSession: boolean
  error: unknown
}

export interface SignInAuthResult {
  user: BackendAuthUser | null
  error: unknown
}

export interface SessionAuthResult {
  session: BackendAuthSession | null
  error: unknown
}

export interface UserAuthResult {
  user: BackendAuthUser | null
  error: unknown
}

export interface AuthErrorResult {
  error: unknown
}

export interface UsernameAvailabilityResult {
  available: boolean | null
  error: unknown
}

export interface AuthGateway {
  /** Preflight username availability check; the unique index remains the race guard. */
  isUsernameAvailable(username: string): Promise<UsernameAvailabilityResult>
  signUp(input: SignUpAuthInput): Promise<SignUpAuthResult>
  signInWithPassword(email: string, password: string): Promise<SignInAuthResult>
  signInWithOAuth(provider: string, redirectTo: string): Promise<AuthErrorResult>
  signOut(): Promise<AuthErrorResult>
  /** Best-effort synchronous removal of any locally persisted session. */
  clearStoredSession(): void
  getUser(): Promise<UserAuthResult>
  getSession(): Promise<SessionAuthResult>
  /** Subscribe to auth state changes. Returns an unsubscribe function. */
  onAuthStateChange(listener: (session: BackendAuthSession | null) => void): () => void
  /** Best-effort synchronous read of the locally persisted session. */
  getStoredSession(): BackendAuthSession | null
}
