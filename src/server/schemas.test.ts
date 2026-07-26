import { describe, expect, it } from 'vitest'
import {
  formatIsoUtcZ,
  OverviewResponseSchema,
  PriceResponseSchema,
  StatementsResponseSchema,
} from './schemas'

describe('formatIsoUtcZ', () => {
  it('formats an aware UTC datetime as ISO 8601 with a Z suffix (news endpoint parity)', () => {
    // Mirrors main.py's `a.published.isoformat().replace("+00:00", "Z")` for the exact
    // example documented on `NewsItem.datetime` (backend/main.py).
    const date = new Date(Date.UTC(2024, 7, 2, 12, 0, 0))
    expect(formatIsoUtcZ(date)).toBe('2024-08-02T12:00:00Z')
  })
})

describe('response schema field order (parity contract)', () => {
  it('PriceResponseSchema.parse orders keys ticker, price', () => {
    const parsed = PriceResponseSchema.parse({ price: 150, ticker: 'AAPL' })
    expect(Object.keys(parsed)).toEqual(['ticker', 'price'])
  })

  it('OverviewResponseSchema.parse orders keys per OverviewResponse and allows nulls', () => {
    const parsed = OverviewResponseSchema.parse({
      day_high: null,
      day_low: null,
      change_percent: null,
      change: null,
      price: 150,
      currency: 'USD',
      sector: null,
      exchange: 'NasdaqGS',
      name: 'Apple Inc.',
      symbol: 'AAPL',
    })
    expect(Object.keys(parsed)).toEqual([
      'symbol',
      'name',
      'exchange',
      'sector',
      'currency',
      'price',
      'change',
      'change_percent',
      'day_low',
      'day_high',
    ])
    expect(parsed.sector).toBeNull()
  })

  it('StatementsResponseSchema.parse orders keys symbol, cik, income, balance, cash_flow', () => {
    const emptyTable = {
      annual: { periods: [], line_items: [] },
      quarterly: { periods: [], line_items: [] },
    }
    const parsed = StatementsResponseSchema.parse({
      cash_flow: emptyTable,
      balance: emptyTable,
      income: emptyTable,
      cik: '0000320193',
      symbol: 'AAPL',
    })
    expect(Object.keys(parsed)).toEqual(['symbol', 'cik', 'income', 'balance', 'cash_flow'])
  })
})
