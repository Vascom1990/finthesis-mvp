import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NEGATIVE_CACHE_MAX_ENTRIES,
  NEGATIVE_CACHE_TTL_MS,
  clearNegative,
  isNegativelyCached,
  negativeCacheSize,
  recordNegative,
  resetNegativeCache,
} from './negativeCache'

describe('negativeCache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetNegativeCache()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('remembers a failed key for the TTL window', () => {
    recordNegative('price:ZZZZ')

    expect(isNegativelyCached('price:ZZZZ')).toBe(true)
    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS - 1)
    expect(isNegativelyCached('price:ZZZZ')).toBe(true)
  })

  it('expires the entry once the window has elapsed', () => {
    recordNegative('price:ZZZZ')

    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS)

    expect(isNegativelyCached('price:ZZZZ')).toBe(false)
  })

  it('drops an expired entry from the map when it is read', () => {
    recordNegative('price:ZZZZ')
    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS)

    expect(isNegativelyCached('price:ZZZZ')).toBe(false)
    expect(negativeCacheSize()).toBe(0)
  })

  it('keys are independent — one failure does not shadow another symbol', () => {
    recordNegative('price:ZZZZ')

    expect(isNegativelyCached('price:AAPL')).toBe(false)
    expect(isNegativelyCached('overview:ZZZZ')).toBe(false)
  })

  it('clearNegative forgets a key immediately', () => {
    recordNegative('price:ZZZZ')

    clearNegative('price:ZZZZ')

    expect(isNegativelyCached('price:ZZZZ')).toBe(false)
  })

  it('clearNegative on an unknown key is a no-op', () => {
    expect(() => clearNegative('price:NOPE')).not.toThrow()
    expect(negativeCacheSize()).toBe(0)
  })

  it('purges expired entries rather than growing past the cap', () => {
    for (let i = 0; i < NEGATIVE_CACHE_MAX_ENTRIES; i++) recordNegative(`price:OLD${i}`)
    expect(negativeCacheSize()).toBe(NEGATIVE_CACHE_MAX_ENTRIES)

    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS)
    recordNegative('price:NEW')

    expect(negativeCacheSize()).toBe(1)
    expect(isNegativelyCached('price:NEW')).toBe(true)
  })

  it('never exceeds the cap even when every entry is still live', () => {
    // An attacker (or a crawler) hitting /api/price/<random> must not be able to grow
    // this map without bound.
    for (let i = 0; i < NEGATIVE_CACHE_MAX_ENTRIES + 50; i++) recordNegative(`price:S${i}`)

    expect(negativeCacheSize()).toBeLessThanOrEqual(NEGATIVE_CACHE_MAX_ENTRIES)
    // The most recent failure survives; the oldest live entries are evicted first.
    expect(isNegativelyCached(`price:S${NEGATIVE_CACHE_MAX_ENTRIES + 49}`)).toBe(true)
    expect(isNegativelyCached('price:S0')).toBe(false)
  })

  it('re-recording a key refreshes its window', () => {
    recordNegative('price:ZZZZ')
    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS - 1)
    recordNegative('price:ZZZZ')

    vi.advanceTimersByTime(NEGATIVE_CACHE_TTL_MS - 1)

    expect(isNegativelyCached('price:ZZZZ')).toBe(true)
    expect(negativeCacheSize()).toBe(1)
  })
})
