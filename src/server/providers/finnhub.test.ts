// Ported from backend/tests/test_finnhub_client.py, including the keyless-degrades-to-
// null path (NEWS-01, NEWS-02).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settings } from '../config'
import {
  _internal,
  fetchCompanyNews,
  isFinnhubLikelyRateLimited,
  resetFinnhubRateLimitTrackerForTests,
} from './finnhub'

let originalKey: string | null

beforeEach(() => {
  originalKey = settings.finnhubApiKey
  settings.finnhubApiKey = 'test-key'
  resetFinnhubRateLimitTrackerForTests()
})

afterEach(() => {
  settings.finnhubApiKey = originalKey
  vi.restoreAllMocks()
})

// One Apple 10-Q-era article; unix timestamp is 2024-08-02T12:00:00Z.
function item(overrides: Record<string, unknown> = {}) {
  return {
    headline: 'A',
    source: 'Reuters',
    url: 'https://x/a',
    datetime: 1722600000,
    ...overrides,
  }
}

function stubGet(payload: unknown) {
  return vi.spyOn(_internal, 'httpGetJson').mockResolvedValue({ status: 200, data: payload })
}

function stubGetStatus(status: number | null, data: unknown) {
  return vi.spyOn(_internal, 'httpGetJson').mockResolvedValue({ status, data })
}

describe('fetchCompanyNews (ports test_finnhub_client.py)', () => {
  it('maps fields and sorts newest-first', async () => {
    stubGet([
      item({ headline: 'older', url: 'https://x/1', datetime: 1000 }),
      item({ headline: 'newest', url: 'https://x/2', datetime: 3000 }),
      item({ headline: 'middle', url: 'https://x/3', datetime: 2000 }),
    ])

    const articles = await fetchCompanyNews('AAPL')

    expect(articles!.map((a) => a.headline)).toEqual(['newest', 'middle', 'older'])
    expect(articles![0].source).toBe('Reuters')
    expect(articles![0].url).toBe('https://x/2')
  })

  it('converts the unix timestamp to ISO-8601 UTC with a Z suffix', async () => {
    stubGet([item({ datetime: 1722600000 })])

    const [article] = (await fetchCompanyNews('AAPL'))!

    expect(article.published).toBe('2024-08-02T12:00:00Z')
    expect(article.published.endsWith('Z')).toBe(true)
  })

  it('skips malformed items (missing headline/url, non-numeric datetime)', async () => {
    stubGet([
      { source: 'R', url: 'https://x/1', datetime: 1000 }, // no headline
      { headline: 'no url', source: 'R', datetime: 1000 }, // no url
      item({ headline: 'bad ts', url: 'https://x/3', datetime: 'not-a-number' }),
      item({ headline: 'good', url: 'https://x/4', datetime: 1000 }),
    ])

    const articles = await fetchCompanyNews('AAPL')

    expect(articles!.map((a) => a.headline)).toEqual(['good'])
  })

  it('skips non-http(s) urls (defense-in-depth against hostile hrefs)', async () => {
    stubGet([
      item({ headline: 'hostile', url: 'javascript:alert(1)', datetime: 2000 }),
      item({ headline: 'also bad', url: 'data:text/html,<script>', datetime: 1500 }),
      item({ headline: 'ok', url: 'https://news/ok', datetime: 1000 }),
    ])

    const articles = await fetchCompanyNews('AAPL')

    expect(articles!.map((a) => a.headline)).toEqual(['ok'])
  })

  it('dedupes by url, keeping the newest', async () => {
    stubGet([
      item({ headline: 'stale', url: 'https://x/dup', datetime: 1000 }),
      item({ headline: 'fresh', url: 'https://x/dup', datetime: 5000 }),
    ])

    const articles = await fetchCompanyNews('AAPL')

    expect(articles).toHaveLength(1)
    expect(articles![0].headline).toBe('fresh')
  })

  it('returns [] (not null) on a successful call with no articles', async () => {
    stubGet([])

    await expect(fetchCompanyNews('AAPL')).resolves.toEqual([])
  })

  it('returns null without calling the provider when the key is unset', async () => {
    settings.finnhubApiKey = null
    const spy = vi.spyOn(_internal, 'httpGetJson')

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns null on an HTTP error (best-effort, never throws)', async () => {
    stubGetStatus(500, null) // a non-429 non-ok response

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()
  })

  it('returns null on a transport failure such as a timeout (best-effort, never throws)', async () => {
    vi.spyOn(_internal, 'httpGetJson').mockRejectedValue(new Error('timeout'))

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()
  })

  it('returns null when the payload is not a list', async () => {
    stubGet({ error: 'rate limited' })

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()
  })

  it('passes symbol, token, and the default 30-day from/to range', async () => {
    settings.finnhubApiKey = 'secret'
    const spy = stubGet([])

    await fetchCompanyNews('AAPL')

    const url = new URL(spy.mock.calls[0][0])
    expect(url.searchParams.get('symbol')).toBe('AAPL')
    expect(url.searchParams.get('token')).toBe('secret')
    const from = new Date(url.searchParams.get('from')!)
    const to = new Date(url.searchParams.get('to')!)
    expect(Math.round((to.getTime() - from.getTime()) / 86_400_000)).toBe(30)
  })

  // #79 / NEWS-12: a custom browsing query supplies its own window, already validated and
  // clamped upstream by server/newsQuery.ts — the provider must send it through verbatim.
  it('sends an explicit range verbatim instead of the default window', async () => {
    const spy = stubGet([])

    await fetchCompanyNews('AAPL', { from: '2026-03-01', to: '2026-03-31' })

    const url = new URL(spy.mock.calls[0][0])
    expect(url.searchParams.get('from')).toBe('2026-03-01')
    expect(url.searchParams.get('to')).toBe('2026-03-31')
    expect(url.searchParams.get('symbol')).toBe('AAPL')
  })

  it('applies the same normalization to a custom range as to the default feed', async () => {
    stubGet([
      item({ headline: 'dup stale', url: 'https://x/dup', datetime: 1000 }),
      item({ headline: 'dup fresh', url: 'https://x/dup', datetime: 5000 }),
      item({ headline: 'malformed', url: 'javascript:alert(1)', datetime: 4000 }),
      item({ headline: 'older', url: 'https://x/older', datetime: 2000 }),
    ])

    const articles = await fetchCompanyNews('AAPL', { from: '2026-03-01', to: '2026-03-31' })

    expect(articles!.map((a) => a.headline)).toEqual(['dup fresh', 'older'])
  })

  it('still degrades to null on a custom range when the key is unset', async () => {
    settings.finnhubApiKey = null
    const spy = vi.spyOn(_internal, 'httpGetJson')

    await expect(
      fetchCompanyNews('AAPL', { from: '2026-03-01', to: '2026-03-31' }),
    ).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('fetchCompanyNews rate-limit classification (REQ-pcrl-005)', () => {
  it('logs a 429 as a rate-limit condition, distinct from a generic failure, and still returns null', async () => {
    stubGetStatus(429, null)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate.?limit/i))
  })

  it('does not classify a non-429 failure as a rate limit', async () => {
    stubGetStatus(500, null)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(fetchCompanyNews('AAPL')).resolves.toBeNull()

    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringMatching(/rate.?limit/i))
  })

  it('flips isFinnhubLikelyRateLimited once 429s cross the streak threshold (finding 87-9)', async () => {
    stubGetStatus(429, null)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(isFinnhubLikelyRateLimited()).toBe(false)

    await fetchCompanyNews('AAPL')
    await fetchCompanyNews('AAPL')
    expect(isFinnhubLikelyRateLimited()).toBe(false)

    await fetchCompanyNews('AAPL')

    expect(isFinnhubLikelyRateLimited()).toBe(true)
  })

  it('does not flag Finnhub as rate-limited from non-429 failures', async () => {
    stubGetStatus(500, null)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    await fetchCompanyNews('AAPL')
    await fetchCompanyNews('AAPL')
    await fetchCompanyNews('AAPL')

    expect(isFinnhubLikelyRateLimited()).toBe(false)
  })
})
