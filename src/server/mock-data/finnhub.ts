// Deterministic Finnhub fixtures for MOCK_PROVIDERS=true (see e2e/README.md).
//
// finnhub.ts's `_internal.httpGetJson` is the single network choke point (mirrors
// yahooFinance.ts / secEdgar.ts); mocking there means the real normalize()/toArticle()
// de-dupe-and-sort logic still runs against these raw items.
//
// The fixtures honour the `from`/`to` range in the request (#79): the browsing UI asks for
// a window and would look broken if the fixtures ignored it and always answered with the
// last few days. Enough articles are returned for paging to be observable end-to-end.
import type { FetchJsonWithStatusResult } from '../httpClient'
import { findMockCompany } from './constants'

/** Two pages at the default page size of 10, so paging is exercised without a huge list. */
const ARTICLE_COUNT = 12

const HEADLINES = [
  (symbol: string) => `${symbol} beats quarterly earnings estimates`,
  (symbol: string) => `${symbol} announces new product line`,
  (symbol: string) => `Analysts weigh in on ${symbol}'s outlook`,
  (symbol: string) => `${symbol} expands into a new market`,
]

const SOURCES = ['Mock Reuters', 'Mock Bloomberg', 'Mock CNBC']

/** Midday UTC on `YYYY-MM-DD`, or `fallback` if the param is missing/unparseable. */
function parseDay(value: string | null, fallback: number): number {
  const parsed = value ? Date.parse(`${value}T12:00:00Z`) : Number.NaN
  return Number.isNaN(parsed) ? fallback : parsed
}

/** `count` articles spread evenly across `[fromMs, toMs]`, newest first. */
function articlesFor(symbol: string, fromMs: number, toMs: number) {
  const step = Math.max(toMs - fromMs, 0) / ARTICLE_COUNT
  return Array.from({ length: ARTICLE_COUNT }, (_, i) => ({
    headline: `${HEADLINES[i % HEADLINES.length](symbol)} (${i + 1})`,
    source: SOURCES[i % SOURCES.length],
    url: `https://example.test/news/${symbol.toLowerCase()}-${i + 1}`,
    datetime: Math.floor((toMs - i * step) / 1000),
  }))
}

async function mockHttpGetJson(url: string): Promise<FetchJsonWithStatusResult> {
  const params = new URL(url).searchParams
  const symbol = params.get('symbol') ?? ''
  const company = findMockCompany(symbol)
  if (!company) return { status: 200, data: [] }

  const now = Date.now()
  const toMs = parseDay(params.get('to'), now)
  const fromMs = parseDay(params.get('from'), toMs - 30 * 86_400_000)
  return { status: 200, data: articlesFor(company.symbol, fromMs, toMs) }
}

export interface FinnhubInternal {
  httpGetJson: (url: string) => Promise<FetchJsonWithStatusResult>
}

export function installFinnhubMocks(internal: FinnhubInternal): void {
  internal.httpGetJson = mockHttpGetJson
}
