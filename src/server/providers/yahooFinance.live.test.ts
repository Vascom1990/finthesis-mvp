// Live-network integration check: proves the real `yahoo-finance2` client's shape still
// matches what `src/routes/api/*.ts` composes and validates against `src/server/schemas.ts`.
// Not run in CI, not run by `npm test` (see vite.config.ts's `test.exclude` and
// `npm run test:live` in package.json) — real network, real rate limits.
import { describe, it, expect } from 'vitest'
import {
  fetchLatestPrice,
  fetchPriceHistory,
  searchSymbols,
  fetchOverview,
  fetchDividends,
} from './yahooFinance'
import {
  HistoryResponseSchema,
  OverviewResponseSchema,
  SymbolSuggestionSchema,
  DividendsResponseSchema,
  PriceResponseSchema,
} from '../schemas'

const TICKER = 'AAPL'

describe('yahooFinance (live)', () => {
  it('fetchLatestPrice resolves a real quote matching PriceResponseSchema', async () => {
    const price = await fetchLatestPrice(TICKER)
    expect(price).not.toBeNull()
    expect(PriceResponseSchema.safeParse({ ticker: TICKER, price }).success).toBe(true)
  })

  it('fetchPriceHistory resolves candles matching HistoryResponseSchema', async () => {
    const history = await fetchPriceHistory(TICKER, '1M')
    expect(history).not.toBeNull()
    expect(history!.length).toBeGreaterThan(0)
    const body = {
      ticker: TICKER,
      period: '1M',
      history: history!.map((p) => ({
        time: p.time,
        value: p.value,
        open: p.open,
        high: p.high,
        low: p.low,
        close: p.close,
        volume: p.volume,
      })),
    }
    expect(HistoryResponseSchema.safeParse(body).success).toBe(true)
  })

  it('searchSymbols resolves suggestions matching SymbolSuggestionSchema', async () => {
    const matches = await searchSymbols('Microsoft')
    expect(matches.length).toBeGreaterThan(0)
    for (const match of matches) {
      expect(SymbolSuggestionSchema.safeParse(match).success).toBe(true)
    }
  })

  it('fetchOverview resolves a real overview matching OverviewResponseSchema', async () => {
    const overview = await fetchOverview(TICKER)
    expect(overview).not.toBeNull()
    const body = {
      symbol: TICKER,
      name: overview!.name,
      exchange: overview!.exchange,
      sector: overview!.sector,
      currency: overview!.currency,
      price: overview!.price,
      change: overview!.change,
      change_percent: overview!.changePercent,
      day_low: overview!.dayLow,
      day_high: overview!.dayHigh,
    }
    expect(OverviewResponseSchema.safeParse(body).success).toBe(true)
  })

  it('fetchDividends resolves events matching DividendsResponseSchema', async () => {
    const events = await fetchDividends(TICKER)
    // AAPL pays dividends, so this must be a real, non-empty history — null or an empty
    // result here would mean the provider silently degraded rather than that AAPL
    // doesn't pay.
    expect(events).not.toBeNull()
    expect(events!.length).toBeGreaterThan(0)
    const body = {
      symbol: TICKER,
      dividends: events!.map((e) => ({ ex_date: e.exDate, amount: e.amount })),
    }
    expect(DividendsResponseSchema.safeParse(body).success).toBe(true)
  })
})
