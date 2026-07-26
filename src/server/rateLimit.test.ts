import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRateLimitStatus, RateLimitTracker, withBackoff } from './rateLimit'

describe('isRateLimitStatus', () => {
  it('classifies 429 as a rate limit', () => {
    expect(isRateLimitStatus(429)).toBe(true)
  })

  it('does not classify a 500 as a rate limit', () => {
    expect(isRateLimitStatus(500)).toBe(false)
  })

  it('does not classify a null status (transport failure) as a rate limit', () => {
    expect(isRateLimitStatus(null)).toBe(false)
  })
})

describe('RateLimitTracker (REQ-pcrl-006: a burst of consecutive failures is flagged)', () => {
  it('does not classify the 1st or 2nd consecutive failure as a rate limit', () => {
    const tracker = new RateLimitTracker()

    expect(tracker.recordFailure('yahooFinance')).toBe(false)
    expect(tracker.recordFailure('yahooFinance')).toBe(false)
  })

  it('classifies the 3rd consecutive failure as a possible rate limit', () => {
    const tracker = new RateLimitTracker()

    tracker.recordFailure('yahooFinance')
    tracker.recordFailure('yahooFinance')

    expect(tracker.recordFailure('yahooFinance')).toBe(true)
  })

  it('resets the streak on success, so a failure afterward is not immediately classified', () => {
    const tracker = new RateLimitTracker()

    tracker.recordFailure('yahooFinance')
    tracker.recordFailure('yahooFinance')
    tracker.recordSuccess('yahooFinance')

    expect(tracker.recordFailure('yahooFinance')).toBe(false)
  })

  it('tracks each provider key independently', () => {
    const tracker = new RateLimitTracker()

    tracker.recordFailure('yahooFinance')
    tracker.recordFailure('yahooFinance')

    // secEdgar's streak is independent — its 1st failure is not yet classified.
    expect(tracker.recordFailure('secEdgar')).toBe(false)
    expect(tracker.recordFailure('yahooFinance')).toBe(true)
  })
})

describe('withBackoff', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('retries a rate-limited failure and returns the eventual success (REQ-pcrl-007)', async () => {
    const thunk = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('MSFT price')
    const isRateLimited = (result: string | null) => result === null

    const promise = withBackoff(thunk, isRateLimited, { retries: 3, baseDelayMs: 100 })
    await vi.advanceTimersByTimeAsync(100)

    await expect(promise).resolves.toBe('MSFT price')
    expect(thunk).toHaveBeenCalledTimes(2)
  })

  it('backs off exponentially between retries (baseDelayMs * 2^attempt)', async () => {
    const thunk = vi.fn().mockResolvedValue(null)
    const isRateLimited = (result: null) => result === null

    const promise = withBackoff(thunk, isRateLimited, { retries: 2, baseDelayMs: 100 })

    expect(thunk).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100) // 100 * 2^0
    expect(thunk).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(200) // 100 * 2^1
    expect(thunk).toHaveBeenCalledTimes(3)

    await promise
  })

  it('propagates the final failure once retries are exhausted (REQ-pcrl-007)', async () => {
    const thunk = vi.fn().mockResolvedValue(null)
    const isRateLimited = (result: null) => result === null

    const promise = withBackoff(thunk, isRateLimited, { retries: 2, baseDelayMs: 10 })
    await vi.advanceTimersByTimeAsync(10)
    await vi.advanceTimersByTimeAsync(20)

    await expect(promise).resolves.toBeNull()
    // 1 initial attempt + 2 retries = 3 calls total.
    expect(thunk).toHaveBeenCalledTimes(3)
  })

  it('does not retry a failure that is not classified as rate-limited', async () => {
    const thunk = vi.fn().mockResolvedValue(null)
    const isRateLimited = () => false

    const result = await withBackoff(thunk, isRateLimited, { retries: 3, baseDelayMs: 100 })

    expect(result).toBeNull()
    expect(thunk).toHaveBeenCalledTimes(1)
  })

  it('does not retry on a successful first attempt', async () => {
    const thunk = vi.fn().mockResolvedValue('ok')
    const isRateLimited = (result: string) => result === null

    const result = await withBackoff(thunk, isRateLimited, { retries: 3, baseDelayMs: 100 })

    expect(result).toBe('ok')
    expect(thunk).toHaveBeenCalledTimes(1)
  })
})
