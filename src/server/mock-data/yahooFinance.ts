// Deterministic yahoo-finance2 fixtures for MOCK_PROVIDERS=true (see e2e/README.md).
//
// Swaps individual methods on yahooFinance.ts's `_internal.client` instead of replacing
// the whole client, mirroring the exact seam yahooFinance.test.ts already spies on
// (`vi.spyOn(_internal.client, 'quote')`) — so the real mapping/rounding/filtering logic
// in fetchLatestPrice/fetchPriceHistory/searchSymbols/fetchOverview/fetchDividends still
// runs, only the network boundary is fake.
import YahooFinance from 'yahoo-finance2'
import { findMockCompany, MOCK_COMPANIES, type MockCompany } from './constants'

// yahoo-finance2's default export is a class value with no same-named type export, so
// `YahooFinance` alone can't be indexed as a type (`YahooFinance['quote']`) — only its
// instance type can.
type Client = InstanceType<typeof YahooFinance>
// The class declares quote/quoteSummary/chart/search as readonly instance properties (TS
// enforces this at the type level even though they're plain assignable fields at
// runtime — yahooFinance.test.ts's `vi.spyOn` sidesteps the same check via a different
// mechanism). Installing mocks needs to actually reassign them, so narrow to a writable view.
type MutableClient = { -readonly [K in 'quote' | 'quoteSummary' | 'chart' | 'search']: Client[K] }

const BASE_PRICE: Record<string, number> = { AAPL: 189.5, MSFT: 415.2 }
const PREVIOUS_CLOSE: Record<string, number> = { AAPL: 186.1, MSFT: 411.0 }

interface ChartOptions {
  period1: Date
  events?: string
}

interface SearchOptions {
  quotesCount?: number
}

function mockQuoteFor(company: MockCompany) {
  const price = BASE_PRICE[company.symbol]
  const previousClose = PREVIOUS_CLOSE[company.symbol]
  return {
    regularMarketPrice: price,
    regularMarketPreviousClose: previousClose,
    longName: company.name,
    shortName: company.name,
    fullExchangeName: `${company.exchange} Exchange (mock)`,
    exchange: company.exchange,
    currency: 'USD',
    dayLow: price - 3,
    dayHigh: price + 3,
    regularMarketDayLow: price - 3,
    regularMarketDayHigh: price + 3,
  }
}

async function mockQuote(ticker: string) {
  const company = findMockCompany(ticker)
  // An unrecognized ticker resolves to an empty quote: fetchLatestPrice/fetchOverview
  // read `regularMarketPrice` off this and correctly treat `undefined` as "no price".
  return (company ? mockQuoteFor(company) : {}) as Awaited<ReturnType<Client['quote']>>
}

async function mockQuoteSummary(ticker: string) {
  const company = findMockCompany(ticker)
  if (!company) throw new Error(`no mock quoteSummary for '${ticker}'`)
  return { assetProfile: { sector: 'Technology' } } as Awaited<ReturnType<Client['quoteSummary']>>
}

/** A deterministic OHLC candle: a gentle upward drift plus a small oscillation. */
function candleFor(company: MockCompany, daysAgo: number, now: Date) {
  const base = BASE_PRICE[company.symbol]
  const date = new Date(now.getTime() - daysAgo * 86_400_000)
  const close = base - daysAgo * 0.05 + Math.sin(daysAgo / 5) * 2
  return {
    date,
    open: close - 0.4,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000_000 + daysAgo * 1_500,
  }
}

function dividendsFor(company: MockCompany, now: Date) {
  // Four quarterly ex-dividend dates over the trailing year, oldest first.
  return [365, 275, 185, 95].map((daysAgo) => ({
    date: new Date(now.getTime() - daysAgo * 86_400_000),
    amount: company.symbol === 'AAPL' ? 0.24 : 0.75,
  }))
}

async function mockChart(ticker: string, opts: ChartOptions) {
  const company = findMockCompany(ticker)
  const now = new Date()

  if (opts.events === 'div') {
    const dividends = company ? dividendsFor(company, now) : []
    return { events: { dividends } } as Awaited<ReturnType<Client['chart']>>
  }

  if (!company) {
    return { quotes: [] } as Awaited<ReturnType<Client['chart']>>
  }

  const days = Math.max(
    1,
    Math.min(400, Math.round((now.getTime() - opts.period1.getTime()) / 86_400_000)),
  )
  const quotes = []
  for (let daysAgo = days; daysAgo >= 0; daysAgo--) {
    quotes.push(candleFor(company, daysAgo, now))
  }
  return { quotes } as Awaited<ReturnType<Client['chart']>>
}

async function mockSearch(query: string, opts: SearchOptions) {
  const trimmed = query.trim().toLowerCase()
  const matches = trimmed
    ? MOCK_COMPANIES.filter(
        (company) =>
          company.symbol.toLowerCase().includes(trimmed) ||
          company.name.toLowerCase().includes(trimmed),
      )
    : []
  const quotes = matches.map((company) => ({
    symbol: company.symbol,
    shortname: company.name,
    exchange: company.exchange,
    quoteType: 'EQUITY',
  }))
  return { quotes: quotes.slice(0, opts.quotesCount ?? quotes.length) } as Awaited<
    ReturnType<Client['search']>
  >
}

/** Swap yahoo-finance2's network-calling methods on `client` for the fixtures above. */
export function installYahooFinanceMocks(client: Client): void {
  const mutable = client as MutableClient
  mutable.quote = mockQuote as Client['quote']
  mutable.quoteSummary = mockQuoteSummary as Client['quoteSummary']
  mutable.chart = mockChart as Client['chart']
  mutable.search = mockSearch as Client['search']
}
