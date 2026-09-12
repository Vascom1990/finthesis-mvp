import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { readPayload, writePayload } from './store'
import {
  cacheIsFresh,
  cachedFetch,
  readCachedUnlessMock,
  rehydrate,
  type CachedFetchOptions,
} from './cacheAside'

vi.mock('./store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('./config', () => ({ settings: { mockProviders: false } }))

const schema = z.object({ value: z.string() })
const DB = {} as never

describe('cacheIsFresh', () => {
  it('is fresh within ttlMs, stale past it', () => {
    const now = Date.now()
    expect(cacheIsFresh(new Date(now - 1_000), 60_000)).toBe(true)
    expect(cacheIsFresh(new Date(now - 120_000), 60_000)).toBe(false)
  })
})

describe('rehydrate', () => {
  it('returns the parsed value on a schema match', () => {
    expect(rehydrate(schema, { value: 'ok' })).toEqual({ value: 'ok' })
  })

  it('returns null when the cached shape no longer matches the schema', () => {
    expect(rehydrate(schema, { wrong: 'shape' })).toBeNull()
  })
})

describe('readCachedUnlessMock', () => {
  beforeEach(() => {
    vi.mocked(readPayload).mockReset()
  })

  it('reads through to the store when mock mode is off', async () => {
    vi.mocked(readPayload).mockResolvedValue(null)
    await readCachedUnlessMock(DB, 'AAPL', 'news')
    expect(readPayload).toHaveBeenCalledWith(DB, 'AAPL', 'news')
  })
})

describe('cachedFetch', () => {
  beforeEach(() => {
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  type Fetched = { value: string }

  function baseOpts(
    overrides: Partial<CachedFetchOptions<Fetched, Fetched>> = {},
  ): CachedFetchOptions<Fetched, Fetched> {
    return {
      db: DB,
      symbol: 'AAPL',
      payloadType: 'thing',
      ttlMs: 60_000,
      noDataDetail: "No data for 'AAPL'.",
      source: 'test-source',
      schema,
      fetch: vi.fn(),
      build: vi.fn((data: Fetched) => data),
      ...overrides,
    }
  }

  it('serves a fresh cache without calling fetch', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'test-source',
      payloadType: 'thing',
      asOf: new Date(),
      data: { value: 'cached' },
    })
    const fetchFn = vi.fn()

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'cached' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('refetches when the cache is stale', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'test-source',
      payloadType: 'thing',
      asOf: new Date(Date.now() - 120_000),
      data: { value: 'stale' },
    })
    const fetchFn = vi.fn().mockResolvedValue({ value: 'fresh' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'fresh' })
    expect(fetchFn).toHaveBeenCalled()
    expect(writePayload).toHaveBeenCalledWith(
      DB,
      expect.objectContaining({ symbol: 'AAPL', source: 'test-source', payloadType: 'thing' }),
    )
  })

  it('refetches when a fresh cache no longer matches the schema (schema-drift miss)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'test-source',
      payloadType: 'thing',
      asOf: new Date(),
      data: { wrongShape: true },
    })
    const fetchFn = vi.fn().mockResolvedValue({ value: 'fresh' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'fresh' })
    expect(fetchFn).toHaveBeenCalled()
  })

  it('falls back to a stale cache when fetch fails', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'test-source',
      payloadType: 'thing',
      asOf: new Date(Date.now() - 120_000),
      data: { value: 'stale' },
    })
    const fetchFn = vi.fn().mockResolvedValue(null)

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'stale' })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('deduplicates concurrent calls for the same key into one fetch (single-flight)', async () => {
    // Without this, a burst of requests for a cold symbol each miss the cache and each
    // call the provider — exactly the burst the TTL exists to prevent.
    let release: (value: Fetched) => void = () => {}
    let started: () => void = () => {}
    const fetchStarted = new Promise<void>((resolve) => (started = resolve))
    const fetchFn = vi.fn(
      () =>
        new Promise<Fetched>((resolve) => {
          release = resolve
          started()
        }),
    )

    const calls = [
      cachedFetch(baseOpts({ fetch: fetchFn })),
      cachedFetch(baseOpts({ fetch: fetchFn })),
      cachedFetch(baseOpts({ fetch: fetchFn })),
    ]
    // The leader reads the store before it fetches, so wait for the fetch to actually
    // begin rather than releasing into a not-yet-called thunk.
    await fetchStarted
    release({ value: 'shared' })
    const results = await Promise.all(calls)

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(writePayload).toHaveBeenCalledTimes(1)
    expect(results).toEqual([{ value: 'shared' }, { value: 'shared' }, { value: 'shared' }])
  })

  it('does not share an in-flight call between different keys', async () => {
    const fetchFn = vi.fn(async () => ({ value: 'v' }))

    await Promise.all([
      cachedFetch(baseOpts({ fetch: fetchFn })),
      cachedFetch(baseOpts({ fetch: fetchFn, payloadType: 'other' })),
      cachedFetch(baseOpts({ fetch: fetchFn, symbol: 'MSFT' })),
    ])

    expect(fetchFn).toHaveBeenCalledTimes(3)
  })

  it('releases the in-flight entry so a later call fetches again', async () => {
    const fetchFn = vi.fn(async () => ({ value: 'v' }))

    await cachedFetch(baseOpts({ fetch: fetchFn }))
    await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('shares a rejection with every concurrent caller, then releases the key', async () => {
    const fetchFn = vi.fn(async () => null)

    const results = await Promise.allSettled([
      cachedFetch(baseOpts({ fetch: fetchFn })),
      cachedFetch(baseOpts({ fetch: fetchFn })),
    ])

    expect(results.every((r) => r.status === 'rejected')).toBe(true)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    await expect(cachedFetch(baseOpts({ fetch: fetchFn }))).rejects.toBeDefined()
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('falls back to a generic 404 detail when noDataDetail is omitted', async () => {
    const fetchFn = vi.fn(async () => null)
    const opts = baseOpts({ fetch: fetchFn })
    delete opts.noDataDetail

    await expect(cachedFetch(opts)).rejects.toMatchObject({
      status: 404,
      detail: expect.stringContaining('AAPL'),
    })
  })

  it('throws a 404 with noDataDetail when fetch fails and there is no usable cache', async () => {
    const fetchFn = vi.fn().mockResolvedValue(null)

    await expect(cachedFetch(baseOpts({ fetch: fetchFn }))).rejects.toMatchObject({
      status: 404,
      detail: "No data for 'AAPL'.",
    })
  })

  it('calls onMiss instead of throwing when fetch fails and there is no usable cache', async () => {
    const fetchFn = vi.fn().mockResolvedValue(null)
    const onMiss = vi.fn().mockReturnValue({ value: 'empty' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn, onMiss }))

    expect(result).toEqual({ value: 'empty' })
    expect(onMiss).toHaveBeenCalled()
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('falls through to fetch (not a 500) when the cache read rejects (finding 87-2)', async () => {
    vi.mocked(readPayload).mockRejectedValue(new Error('db down'))
    const fetchFn = vi.fn().mockResolvedValue({ value: 'fresh' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'fresh' })
    expect(fetchFn).toHaveBeenCalled()
  })

  it('still returns the fresh response (not a 500) when the cache write rejects (finding 87-2)', async () => {
    vi.mocked(writePayload).mockRejectedValue(new Error('db down'))
    const fetchFn = vi.fn().mockResolvedValue({ value: 'fresh' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'fresh' })
  })

  it('caches a successful fetch', async () => {
    const fetchFn = vi.fn().mockResolvedValue({ value: 'new' })

    const result = await cachedFetch(baseOpts({ fetch: fetchFn }))

    expect(result).toEqual({ value: 'new' })
    expect(writePayload).toHaveBeenCalledWith(DB, {
      symbol: 'AAPL',
      source: 'test-source',
      payloadType: 'thing',
      data: { value: 'new' },
    })
  })
})
