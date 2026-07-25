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
