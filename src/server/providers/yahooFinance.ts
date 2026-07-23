// Yahoo Finance provider client — ports backend/providers/yfinance_client.py onto
// `yahoo-finance2` (Node 22+, replacing the unofficial Python `yfinance` library — no
// `pandas`-equivalent remains, just plain objects).
//
// Yahoo is accessed through an unofficial API and can fail without notice, so every call
// here is **best-effort**: failures are caught and turned into a safe absent sentinel
// (`null` / `[]`), never thrown. Callers stay simple and the app never 500s because
// Yahoo hiccupped.
import YahooFinance from 'yahoo-finance2'

export interface SymbolMatch {
  symbol: string
  name: string
  exchange: string
  type: string
}

export interface PricePoint {
  time: string // ISO date (YYYY-MM-DD) of the candle
  value: number // = close; the single value a line/area chart plots
  open: number
  high: number
  low: number
  close: number
  volume: number
}

// The single client instance this module calls through, held on a mutable object so
// tests can replace its methods (mirrors the secEdgar provider's `_internal` convention
// — an ESM `export function` binding can't be reassigned by a spy from outside the
// module, but an object's methods can).
export const _internal = { client: new YahooFinance() }

function maybeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Return the most recent closing price, or `null` if unknown/unavailable. */
export async function fetchLatestPrice(ticker: string): Promise<number | null> {
  try {
    const quote = await _internal.client.quote(ticker)
    return maybeNumber(quote?.regularMarketPrice)
  } catch {
    return null
  }
}

// Maps the app's provider-neutral period tokens (1D/1W/1M/6M/1Y/YTD/MAX) to a
// `yahoo-finance2` `chart()` lookback window. `yahoo-finance2`'s `chart()` takes an
// explicit `period1` start date rather than yfinance's named periods, so each token
// resolves to a start date relative to `now`; the app has no 1-week yfinance period
// either, so "1W" uses a 7-calendar-day lookback (yfinance's Python port used its
// nearest equivalent, the 5-trading-day range — see yfinance_client.py's `_YF_PERIOD`).
function periodStart(period: string, now: Date): Date {
  const start = new Date(now)
  switch (period) {
    case '1D':
      start.setUTCDate(start.getUTCDate() - 1)
      return start
    case '1W':
      start.setUTCDate(start.getUTCDate() - 7)
      return start
    case '1M':
      start.setUTCMonth(start.getUTCMonth() - 1)
      return start
    case '6M':
      start.setUTCMonth(start.getUTCMonth() - 6)
      return start
    case '1Y':
      start.setUTCFullYear(start.getUTCFullYear() - 1)
      return start
    case 'YTD':
      return new Date(Date.UTC(now.getUTCFullYear(), 0, 1))
    case 'MAX':
      return new Date('1970-01-01T00:00:00.000Z')
    default:
      // Unknown token: fall back to a 1-month window rather than throwing.
      start.setUTCMonth(start.getUTCMonth() - 1)
      return start
  }
}

/**
 * Return OHLC candles for `period`, or an empty list if unknown/unavailable.
 *
 * `period` is an app token (1D/1W/1M/6M/1Y/YTD/MAX).
 *
 * Yahoo occasionally returns rows with gaps (a holiday half-session, a halted symbol). A
 * candle needs all four OHLC legs to be drawable, so incomplete rows are dropped rather
 * than passed on as zeros, which would render as a spike to the axis floor.
 */
export async function fetchPriceHistory(ticker: string, period: string): Promise<PricePoint[]> {
  let quotes: Array<{
    date: Date
    open: number | null
    high: number | null
    low: number | null
    close: number | null
    volume: number | null
  }>
  try {
    const result = await _internal.client.chart(ticker, {
      period1: periodStart(period, new Date()),
      interval: '1d',
    })
    quotes = result.quotes
  } catch {
    return []
  }
  if (!quotes || quotes.length === 0) return []

  const candles: PricePoint[] = []
  for (const row of quotes) {
    const open = maybeNumber(row.open)
    const high = maybeNumber(row.high)
    const low = maybeNumber(row.low)
    const close = maybeNumber(row.close)
    if (open === null || high === null || low === null || close === null) continue
    candles.push({
      time: row.date.toISOString().slice(0, 10),
      value: close,
      open,
      high,
      low,
      close,
      // Volume is absent for some instruments (indices, FX); 0 reads as "no data" and
      // simply renders no volume bar.
      volume: maybeNumber(row.volume) ?? 0,
    })
  }
  return candles
}
