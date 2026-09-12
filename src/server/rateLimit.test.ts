import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createProviderRateLimit,
  isRateLimitStatus,
  RATE_LIMIT_STREAK_THRESHOLD,
  RateLimitTracker,
  withBackoff,
} from './rateLimit'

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

describe('RateLimitTracker classification reads', () => {
  it('reports a key as rate-limited only once the streak crosses the threshold', () => {
    const tracker = new RateLimitTracker()

    for (let i = 1; i < RATE_LIMIT_STREAK_THRESHOLD; i++) {
      tracker.recordFailure('k')
      expect(tracker.isLikelyRateLimited('k')).toBe(false)
    }
    tracker.recordFailure('k')

    expect(tracker.isLikelyRateLimited('k')).toBe(true)
    expect(tracker.isAnyLikelyRateLimited()).toBe(true)
  })

  it('does not record anything when read', () => {
    const tracker = new RateLimitTracker()

    tracker.isLikelyRateLimited('k')
    tracker.isLikelyRateLimited('k')
    tracker.isLikelyRateLimited('k')

    expect(tracker.isLikelyRateLimited('k')).toBe(false)
  })

  it('clear() drops every streak', () => {
    const tracker = new RateLimitTracker()
    for (let i = 0; i < RATE_LIMIT_STREAK_THRESHOLD; i++) tracker.recordFailure('k')

    tracker.clear()

    expect(tracker.isLikelyRateLimited('k')).toBe(false)
    expect(tracker.isAnyLikelyRateLimited()).toBe(false)
  })
})

describe('createProviderRateLimit (REQ-pcrl-006)', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('flags a streak concentrated on one operation', () => {
    const rl = createProviderRateLimit('acme')

    rl.recordFailure('quote')
    rl.recordFailure('quote')
    expect(warnSpy).not.toHaveBeenCalled()

    rl.recordFailure('quote')

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/acme: possible rate limit on quote/i),
    )
    expect(rl.isLikelyRateLimited('quote')).toBe(true)
  })

  it('keeps flagging one op even when a busier op keeps succeeding', () => {
    // The masking case: `search` backs autocomplete and is uncached, so on a single
    // provider-wide streak one successful keystroke resets the streak that quote
    // failures were building and the detector never fires.
    const rl = createProviderRateLimit('acme')

    rl.recordFailure('quote')
    rl.recordSuccess('search')
    rl.recordFailure('quote')
    rl.recordSuccess('search')
    rl.recordFailure('quote')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate limit/i))
    expect(rl.isLikelyRateLimited('quote')).toBe(true)
    expect(rl.isLikelyRateLimited('search')).toBe(false)
  })

  it('flags a throttle spread thinly across several operations', () => {
    // The complementary case: no single op reaches the threshold, but the provider is
    // clearly pushing back. This is the normal shape for a multi-endpoint walk.
    const rl = createProviderRateLimit('acme')

    rl.recordFailure('tickers')
    rl.recordFailure('submissions')
    rl.recordFailure('filingDocument')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate limit/i))
  })

  it('resets both streaks on a success', () => {
    const rl = createProviderRateLimit('acme')

    rl.recordFailure('quote')
    rl.recordFailure('quote')
    rl.recordSuccess('quote')
    rl.recordFailure('quote')

    expect(warnSpy).not.toHaveBeenCalled()
    expect(rl.isLikelyRateLimited()).toBe(false)
  })

  it('warns exactly once across ten consecutive failures on one op (finding 87-7)', () => {
    const rl = createProviderRateLimit('acme')

    for (let i = 0; i < 10; i++) rl.recordFailure('quote')

    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('resetForTests clears every op', () => {
    const rl = createProviderRateLimit('acme')
    for (let i = 0; i < RATE_LIMIT_STREAK_THRESHOLD; i++) rl.recordFailure('quote')

    rl.resetForTests()

    expect(rl.isLikelyRateLimited('quote')).toBe(false)
    expect(rl.isLikelyRateLimited()).toBe(false)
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

  it('waits at least half the exponential ceiling (jitter floor)', async () => {
    const thunk = vi.fn().mockResolvedValue(null)
    const isRateLimited = (result: null) => result === null

    const promise = withBackoff(thunk, isRateLimited, { retries: 1, baseDelayMs: 100 })

    expect(thunk).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(49) // below the 50ms floor of 100 * [0.5, 1)
    expect(thunk).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(51) // past the 100ms ceiling
    expect(thunk).toHaveBeenCalledTimes(2)

    await promise
  })

  it('stops retrying once the signal aborts, without waiting out the delay', async () => {
    const thunk = vi.fn().mockResolvedValue(null)
    const isRateLimited = (result: null) => result === null
    const controller = new AbortController()

    const promise = withBackoff(thunk, isRateLimited, {
      retries: 5,
      baseDelayMs: 60_000,
      signal: controller.signal,
    })
    controller.abort()

    await expect(promise).resolves.toBeNull()
    expect(thunk).toHaveBeenCalledTimes(1)
  })

  it('does not start a retry when the signal is already aborted', async () => {
    const thunk = vi.fn().mockResolvedValue(null)

    const result = await withBackoff(thunk, () => true, {
      retries: 5,
      baseDelayMs: 100,
      signal: AbortSignal.abort(),
    })

    expect(result).toBeNull()
    expect(thunk).toHaveBeenCalledTimes(1)
  })
})
