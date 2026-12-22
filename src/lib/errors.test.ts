import { describe, expect, it } from 'vitest'
import { appError, toAppError, toErrorMessage } from './errors'

describe('toErrorMessage', () => {
  it('passes through AppError messages unchanged', () => {
    expect(toErrorMessage(appError('not-found', 'Workout slot was not found.'), 'fallback'))
      .toBe('Workout slot was not found.')
  })

  it('maps transient network, timeout, rate-limit and auth failures to friendly messages', () => {
    expect(toErrorMessage(new TypeError('Failed to fetch'), 'fallback'))
      .toMatch(/Network error/i)
    const timeout = new Error('Request timed out')
    timeout.name = 'TimeoutError'
    expect(toErrorMessage(timeout, 'fallback')).toMatch(/timed out/i)
    expect(toErrorMessage({ status: 429, message: 'rate limit' }, 'fallback'))
      .toMatch(/Too many requests/i)
    expect(toErrorMessage({ status: 401, message: 'JWT expired' }, 'fallback'))
      .toMatch(/session has expired/i)
  })

  it('never leaks raw Postgres/PostgREST errors', () => {
    expect(toErrorMessage(
      { code: '42P01', message: 'relation "user_profiles" does not exist' },
      'Could not load data.',
    )).toBe('Could not load data.')

    expect(toErrorMessage(
      new Error('permission denied for table workout_plans'),
      'Could not load data.',
    )).toBe('Could not load data.')

    expect(toErrorMessage(
      { message: 'insert failed', details: 'Key (user_id)=(123) already exists', hint: '' },
      'Could not save.',
    )).toBe('Could not save.')

    expect(toErrorMessage(
      new Error('duplicate key value violates unique constraint "workout_day_completions_pkey"'),
      'Could not save.',
    )).toBe('Could not save.')

    expect(toErrorMessage(
      { code: 'PGRST116', message: 'JSON object requested, multiple rows returned' },
      'Could not load.',
    )).toBe('Could not load.')
  })

  it('keeps safe application/validation messages', () => {
    expect(toErrorMessage(new Error('Recording is empty. Please record again.'), 'fallback'))
      .toBe('Recording is empty. Please record again.')
    expect(toErrorMessage('You can only edit exercises you created.', 'fallback'))
      .toBe('You can only edit exercises you created.')
  })

  it('falls back for empty, non-Error and unsafe string values', () => {
    expect(toErrorMessage(null, 'fallback')).toBe('fallback')
    expect(toErrorMessage(undefined, 'fallback')).toBe('fallback')
    expect(toErrorMessage('', 'fallback')).toBe('fallback')
    expect(toErrorMessage(new Error(''), 'fallback')).toBe('fallback')
    expect(toErrorMessage('column foo does not exist', 'fallback')).toBe('fallback')
    expect(toErrorMessage(42, 'fallback')).toBe('fallback')
  })
})

describe('toAppError', () => {
  it('returns an existing AppError untouched', () => {
    const original = appError('forbidden', 'Nope')
    expect(toAppError(original, 'fallback')).toBe(original)
  })

  it('wraps unknown failures as safe AppErrors with the given code', () => {
    const wrapped = toAppError(
      { code: '23505', message: 'duplicate key value violates unique constraint' },
      'Could not save.',
      'data',
    )
    expect(wrapped.code).toBe('data')
    expect(wrapped.message).toBe('Could not save.')
    expect(wrapped).toBeInstanceOf(Error)
  })

  it('preserves network diagnostics in the wrapped message', () => {
    const wrapped = toAppError(new TypeError('Failed to fetch'), 'Could not load.', 'network')
    expect(wrapped.code).toBe('network')
    expect(wrapped.message).toMatch(/Network error/i)
  })
})
