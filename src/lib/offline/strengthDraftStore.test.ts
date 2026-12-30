import { beforeEach, describe, expect, it } from 'vitest'
import {
  STRENGTH_DRAFT_VERSION, deleteStrengthDraft, hasStrengthDraft, readStrengthDraft, saveStrengthDraft,
} from './strengthDraftStore'
import { createEmptySession, emptySet, newStrengthExercise } from '../strengthModel'
import { enqueueMutation, listMutations } from './queue'
import { MUTATION_TYPES } from './mutationTypes'
import { getOfflineStorage, resetOfflineStorageForTests, userScopedKey } from './storage'

const USER_A = 'user-a'
const USER_B = 'user-b'

function draftInput() {
  const session = createEmptySession({
    now: new Date('2026-12-31T08:00:00.000Z'),
    timezone: 'UTC',
    localDate: '2026-12-31',
  })
  // An in-progress exercise may have an empty set before the user fills it in.
  session.exercises = [newStrengthExercise(7, 'Bench Press', 0, { sets: 1 })]
  session.exercises[0].sets[0] = { ...emptySet(0), reps: null }
  return {
    id: session.id,
    startedAtWall: Date.parse('2026-12-31T08:00:00.000Z'),
    timezone: 'UTC',
    localDate: '2026-12-31',
    session,
  }
}

beforeEach(() => {
  resetOfflineStorageForTests()
})

describe('strength draft store', () => {
  it('writes, reads and deletes one active draft per user under a scoped key', async () => {
    const input = draftInput()
    const saved = await saveStrengthDraft(USER_A, input, 1000)
    expect(saved).toMatchObject({
      v: STRENGTH_DRAFT_VERSION,
      ownerId: USER_A,
      id: input.id,
      startedAtWall: input.startedAtWall,
      savedAtWall: 1000,
      timezone: 'UTC',
      localDate: '2026-12-31',
    })
    expect(saved.session.exercises[0].sets[0].reps).toBeNull()
    expect(await hasStrengthDraft(USER_A)).toBe(true)
    expect(await readStrengthDraft(USER_A)).toEqual(saved)

    // The same key is overwritten on later saves, keeping one active draft.
    const updated = await saveStrengthDraft(USER_A, {
      ...input,
      session: { ...input.session, name: 'Updated' },
    }, 2000)
    expect(updated.savedAtWall).toBe(2000)
    expect((await readStrengthDraft(USER_A))?.session.name).toBe('Updated')
    expect((await readStrengthDraft(USER_B))).toBeNull()
    expect(await hasStrengthDraft(USER_B)).toBe(false)

    // A draft belonging to another owner id is ignored even if the key exists.
    await getOfflineStorage().put('strengthDrafts', userScopedKey(USER_B, 'active'), saved)
    expect(await readStrengthDraft(USER_B)).toBeNull()
    expect(await hasStrengthDraft(USER_B)).toBe(false)

    await deleteStrengthDraft(USER_A)
    expect(await readStrengthDraft(USER_A)).toBeNull()
    expect(await hasStrengthDraft(USER_A)).toBe(false)
  })

  it('rejects corrupt, mismatched or invalid drafts', async () => {
    const input = draftInput()
    const valid = await saveStrengthDraft(USER_A, input)
    const storage = getOfflineStorage()

    const cases: unknown[] = [
      null,
      'draft',
      { ...valid, v: 2 },
      { ...valid, ownerId: USER_B },
      { ...valid, id: 'not-the-session-id' },
      { ...valid, startedAtWall: Number.NaN },
      { ...valid, savedAtWall: Number.POSITIVE_INFINITY },
      { ...valid, timezone: '' },
      { ...valid, localDate: '' },
      { ...valid, originWeekStart: '2026-12-28' },
      { ...valid, originWeekday: 'Thursday' },
      { ...valid, originWeekStart: 'not-a-date', originWeekday: 'Thursday' },
      { ...valid, originWeekStart: '2026-12-28', originWeekday: 'Funday' },
      { ...valid, session: { ...valid.session, id: 'bad' } },
      { ...valid, session: { ...valid.session, timezone: '' } },
      { ...valid, session: { ...valid.session, exercises: [{ ...valid.session.exercises[0], id: 'bad' }] } },
    ]
    for (const record of cases) {
      await storage.put('strengthDrafts', userScopedKey(USER_A, 'active'), record)
      expect(await readStrengthDraft(USER_A)).toBeNull()
      expect(await hasStrengthDraft(USER_A)).toBe(false)
    }
  })

  it('is cleared with all other user-scoped offline data on sign-out/account cleanup', async () => {
    const input = draftInput()
    await saveStrengthDraft(USER_A, input)
    await enqueueMutation(USER_A, MUTATION_TYPES.strengthSessionDelete, { sessionId: input.id })
    await saveStrengthDraft(USER_B, draftInput())
    await enqueueMutation(USER_B, MUTATION_TYPES.strengthSessionDelete, { sessionId: draftInput().id })

    expect((await listMutations(USER_A)).length).toBe(1)
    await getOfflineStorage().clearUser(USER_A)
    expect(await readStrengthDraft(USER_A)).toBeNull()
    expect(await listMutations(USER_A)).toEqual([])
    // Other users' drafts and queues are untouched.
    expect(await readStrengthDraft(USER_B)).not.toBeNull()
    expect((await listMutations(USER_B)).length).toBe(1)
  })
})
