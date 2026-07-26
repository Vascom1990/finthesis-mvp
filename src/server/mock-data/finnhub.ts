// Deterministic Finnhub fixtures for MOCK_PROVIDERS=true (see e2e/README.md).
//
// finnhub.ts's `_internal.httpGetJson` is the single network choke point (mirrors
// yahooFinance.ts / secEdgar.ts); mocking there means the real normalize()/toArticle()
// de-dupe-and-sort logic still runs against these raw items.
import { findMockCompany } from './constants'

function articlesFor(symbol: string) {
  const now = Date.now()
  return [
    {
      headline: `${symbol} beats quarterly earnings estimates`,
      source: 'Mock Reuters',
      url: `https://example.test/news/${symbol.toLowerCase()}-1`,
      datetime: Math.floor((now - 1 * 86_400_000) / 1000),
    },
    {
      headline: `${symbol} announces new product line`,
      source: 'Mock Bloomberg',
      url: `https://example.test/news/${symbol.toLowerCase()}-2`,
      datetime: Math.floor((now - 2 * 86_400_000) / 1000),
    },
    {
      headline: `Analysts weigh in on ${symbol}'s outlook`,
      source: 'Mock CNBC',
      url: `https://example.test/news/${symbol.toLowerCase()}-3`,
      datetime: Math.floor((now - 3 * 86_400_000) / 1000),
    },
  ]
}

async function mockHttpGetJson(url: string): Promise<unknown | null> {
  const params = new URL(url).searchParams
  const symbol = params.get('symbol') ?? ''
  const company = findMockCompany(symbol)
  return company ? articlesFor(company.symbol) : []
}

export interface FinnhubInternal {
  httpGetJson: (url: string) => Promise<unknown | null>
}

export function installFinnhubMocks(internal: FinnhubInternal): void {
  internal.httpGetJson = mockHttpGetJson
}
