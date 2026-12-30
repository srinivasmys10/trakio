import { WEEKDAYS, type StrengthSessionInput, type Weekday } from '../../types'
import { validateStrengthSessionInput } from '../strengthModel'
import { getOfflineStorage, userScopedKey } from './storage'

// ─── In-progress strength session draft (Phase 2A) ───────────────────────────
// One active draft per account under `${userId}::active`, persisted after
// meaningful edits so a reload or crash resumes the same session with the same
// UUIDs. Drafts are local only: they are never cached in the read cache or
// uploaded until the user finishes the session. Sign-out cleanup removes them
// through `clearUser`.

export const STRENGTH_DRAFT_VERSION = 1

export interface StrengthDraft {
  v: 1
  ownerId: string
  id: string
  startedAtWall: number
  timezone: string
  localDate: string
  savedAtWall: number
  session: StrengthSessionInput
  /** Optional planner target when the draft was started from a planned day. */
  originWeekStart?: string
  originWeekday?: Weekday
}

const ACTIVE_KEY = (userId: string) => userScopedKey(userId, 'active')

function isStrengthDraft(value: unknown, userId: string): value is StrengthDraft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Record<string, unknown>
  const hasOriginWeek = draft.originWeekStart !== undefined
  const hasOriginDay = draft.originWeekday !== undefined
  const validOrigin = hasOriginWeek === hasOriginDay && (!hasOriginWeek || (
    typeof draft.originWeekStart === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(draft.originWeekStart)
    && typeof draft.originWeekday === 'string'
    && (WEEKDAYS as readonly string[]).includes(draft.originWeekday)
  ))
  return draft.v === STRENGTH_DRAFT_VERSION
    && draft.ownerId === userId
    && typeof draft.id === 'string' && draft.id.length > 0
    && typeof draft.startedAtWall === 'number' && Number.isFinite(draft.startedAtWall)
    && typeof draft.savedAtWall === 'number' && Number.isFinite(draft.savedAtWall)
    && typeof draft.timezone === 'string' && draft.timezone.length > 0
    && typeof draft.localDate === 'string' && draft.localDate.length > 0
    && validOrigin
    && validateStrengthSessionInput(draft.session, { allowEmptySets: true }) === null
    && (draft.session as { id?: unknown }).id === draft.id
}

/** Reads and validates the active draft; corrupt or foreign-user records return null. */
export async function readStrengthDraft(userId: string): Promise<StrengthDraft | null> {
  try {
    const raw = await getOfflineStorage().get<unknown>('strengthDrafts', ACTIVE_KEY(userId))
    if (!raw) return null
    if (!isStrengthDraft(raw, userId)) return null
    return raw
  } catch {
    return null
  }
}

export async function saveStrengthDraft(userId: string, draft: Omit<StrengthDraft, 'v' | 'ownerId' | 'savedAtWall'>, now = Date.now()): Promise<StrengthDraft> {
  const record: StrengthDraft = {
    v: STRENGTH_DRAFT_VERSION,
    ownerId: userId,
    id: draft.id,
    startedAtWall: draft.startedAtWall,
    timezone: draft.timezone,
    localDate: draft.localDate,
    savedAtWall: now,
    session: draft.session,
    ...(draft.originWeekStart && draft.originWeekday
      ? { originWeekStart: draft.originWeekStart, originWeekday: draft.originWeekday }
      : {}),
  }
  await getOfflineStorage().put('strengthDrafts', ACTIVE_KEY(userId), record)
  return record
}

export async function deleteStrengthDraft(userId: string): Promise<void> {
  await getOfflineStorage().delete('strengthDrafts', ACTIVE_KEY(userId))
}

export async function hasStrengthDraft(userId: string): Promise<boolean> {
  const raw = await getOfflineStorage().get<unknown>('strengthDrafts', ACTIVE_KEY(userId))
  return isStrengthDraft(raw, userId)
}
