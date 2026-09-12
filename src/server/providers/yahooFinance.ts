// Yahoo Finance provider client — ports backend/providers/yfinance_client.py onto
// `yahoo-finance2` (Node 22+, replacing the unofficial Python `yfinance` library — no
// `pandas`-equivalent remains, just plain objects).
//
// Yahoo is accessed through an unofficial API and can fail without notice, so every call
// here is **best-effort**: failures are caught and turned into a safe absent sentinel
// (`null` / `[]`), never thrown. Callers stay simple and the app never 500s because
// Yahoo hiccupped.
import YahooFinance from 'yahoo-finance2'
import { settings } from '../config'
import { installYahooFinanceMocks } from '../mock-data/yahooFinance'
import { logProviderError } from '../logger'
import { createProviderRateLimit } from '../rateLimit'

const PROVIDER = 'yahooFinance'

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

export interface Overview {
  name: string | null
  exchange: string | null
  sector: string | null
  currency: string | null
  price: number
  change: number | null
  changePercent: number | null
  dayLow: number | null
  dayHigh: number | null
  /**
   * True when the sector lookup itself failed (transport/throttle), as opposed to a
   * legitimate "this symbol has no asset profile" result (e.g. ETFs/funds). The route
   * layer uses this to skip caching a partial overview, so the next request retries the
   * sector lookup instead of serving a blank sector for the full TTL window.
   */
  sectorFetchFailed: boolean
}

export interface DividendEvent {
  exDate: string // ISO date (YYYY-MM-DD)
  amount: number
}

// The single client instance this module calls through, held on a mutable object so
// tests can replace its methods (mirrors the secEdgar provider's `_internal` convention
// — an ESM `export function` binding can't be reassigned by a spy from outside the
// module, but an object's methods can).
// suppressNotices silences the library's one-time console notice (a feedback-survey
// plug); it isn't an error or deprecation and would otherwise print on every cold start.
export const _internal = { client: new YahooFinance({ suppressNotices: ['yahooSurvey'] }) }

if (settings.mockProviders) {
  installYahooFinanceMocks(_internal.client)
}

function maybeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * True when `err` is a `yahoo-finance2` schema-validation failure whose reported errors
 * are confined to the `assetProfile` field — i.e. the symbol genuinely has no asset
 * profile (ETFs/funds), as opposed to a broader shape mismatch (e.g. a throttle/challenge
 * page that fails validation everywhere).
 *
 * `yahoo-finance2` does not export its `FailedYahooValidationError` class from any public
 * subpath (checked against `node_modules/yahoo-finance2`'s `package.json#exports`, which
 * only exposes the top-level client, `createYahooFinance`, `modules/*`, `other/*`, and a
 * few `lib/*` entries — not `lib/errors`), so `instanceof` isn't available here. This
 * checks the error's `name` (matching the class's own `name` property) and inspects its
 * `errors` array (present on every real `FailedYahooValidationError`, each entry carrying
 * an `instancePath` pointing at the offending field) rather than trusting the name alone —
 * a general validation error will report failures outside `/assetProfile` and must still
 * count as a real failure.
 */
function isAssetProfileAbsentError(err: unknown): boolean {
  if (!(err instanceof Error) || err.name !== 'FailedYahooValidationError') return false
  const validationErrors = (err as { errors?: unknown }).errors
  if (!Array.isArray(validationErrors) || validationErrors.length === 0) return false
  return validationErrors.every((entry) => {
    const path = (entry as { instancePath?: unknown })?.instancePath
    return (
      typeof path === 'string' && (path === '/assetProfile' || path.startsWith('/assetProfile/'))
    )
  })
}

// Heuristic rate-limit detection (REQ-pcrl-006): Yahoo's unofficial API exposes no formal
// rate-limit signal, so a streak of consecutive failures stands in for one. Streaks are
// keyed per underlying Yahoo operation rather than per provider — `search` backs
// autocomplete and is deliberately uncached, so it runs far more often than `quote`, and
// a shared streak would let one successful keystroke reset the streak that price failures
// were accumulating. See `createProviderRateLimit`.
const OP_QUOTE = 'quote'
const OP_CHART = 'chart'
const OP_SEARCH = 'search'
const OP_QUOTE_SUMMARY = 'quoteSummary'

const rateLimit = createProviderRateLimit(PROVIDER)

/**
 * Whether Yahoo currently looks throttled — for `op` if given, else across every op.
 * Read by `ingestion.ts` to widen its retry spacing rather than hammering a provider
 * that is already pushing back.
 */
export function isYahooLikelyRateLimited(op?: string): boolean {
  return rateLimit.isLikelyRateLimited(op)
}

/** Test-only: reset the in-process rate-limit streaks so tests don't leak state. */
export function resetYahooRateLimitTrackerForTests(): void {
  rateLimit.resetForTests()
}

/** Return the most recent closing price, or `null` if unknown/unavailable. */
export async function fetchLatestPrice(ticker: string): Promise<number | null> {
  try {
    const quote = await _internal.client.quote(ticker)
    rateLimit.recordSuccess(OP_QUOTE)
    return maybeNumber(quote?.regularMarketPrice)
  } catch (err) {
    logProviderError(PROVIDER, 'fetchLatestPrice failed', err)
    rateLimit.recordFailure(OP_QUOTE)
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
 * Return OHLC candles for `period`, `[]` for a symbol with no candles in the window, or
 * `null` on a provider failure.
 *
 * `period` is an app token (1D/1W/1M/6M/1Y/YTD/MAX).
 *
 * `null` (failure) is distinct from `[]` (a successful fetch that found no candles),
 * matching the `null`-on-failure convention the other fetchers here use — it is what lets
 * a caller's cache-aside fall back to stale data on a failure instead of treating the
 * outage as "this symbol has no history".
 *
 * Yahoo occasionally returns rows with gaps (a holiday half-session, a halted symbol). A
 * candle needs all four OHLC legs to be drawable, so incomplete rows are dropped rather
 * than passed on as zeros, which would render as a spike to the axis floor.
 */
export async function fetchPriceHistory(
  ticker: string,
  period: string,
): Promise<PricePoint[] | null> {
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
    rateLimit.recordSuccess(OP_CHART)
  } catch (err) {
    logProviderError(PROVIDER, 'fetchPriceHistory failed', err)
    rateLimit.recordFailure(OP_CHART)
    return null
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

/**
 * Return symbol suggestions for a free-text query (company name or partial ticker).
 *
 * Empty/blank queries return an empty list without calling the provider. Only quotes
 * that carry a symbol (i.e. Yahoo Finance instruments, not Crunchbase entries) are kept.
 */
export async function searchSymbols(query: string, limit = 7): Promise<SymbolMatch[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  let quotes: Array<Record<string, unknown>>
  try {
    const result = await _internal.client.search(trimmed, { quotesCount: limit })
    quotes = result.quotes
    rateLimit.recordSuccess(OP_SEARCH)
  } catch (err) {
    logProviderError(PROVIDER, 'searchSymbols failed', err)
    rateLimit.recordFailure(OP_SEARCH)
    return []
  }

  const matches: SymbolMatch[] = []
  for (const quote of quotes) {
    const symbol = quote.symbol
    if (typeof symbol !== 'string' || !symbol) continue
    matches.push({
      symbol,
      name: (quote.shortname as string | undefined) || (quote.longname as string | undefined) || '',
      exchange: (quote.exchange as string | undefined) || '',
      type: (quote.quoteType as string | undefined) || '',
    })
  }
  return matches
}

/**
 * Return a normalized quote + profile for `ticker`, or `null` if unknown/unavailable.
 *
 * Best-effort: any provider failure returns `null` (the caller turns that into a clean
 * 404 rather than a 500). The sector lookup (a separate `quoteSummary` call) is itself
 * best-effort within a successful overview — a sector-fetch failure still yields an
 * overview with `sector: null` rather than failing the whole call.
 */
export async function fetchOverview(ticker: string): Promise<Overview | null> {
  let quote: Awaited<ReturnType<typeof _internal.client.quote>>
  try {
    quote = await _internal.client.quote(ticker)
    rateLimit.recordSuccess(OP_QUOTE)
  } catch (err) {
    logProviderError(PROVIDER, 'fetchOverview failed', err)
    rateLimit.recordFailure(OP_QUOTE)
    return null
  }
  if (!quote) return null

  const price =
    maybeNumber(quote.regularMarketPrice) ?? maybeNumber(quote.regularMarketPreviousClose)
  if (price === null) {
    // No usable quote — treat as an unknown symbol.
    return null
  }

  const previousClose = maybeNumber(quote.regularMarketPreviousClose)
  let change: number | null = null
  let changePercent: number | null = null
  if (previousClose) {
    change = price - previousClose
    changePercent = (change / previousClose) * 100
  }

  let sector: string | null = null
  let sectorFetchFailed = false
  try {
    const summary = await _internal.client.quoteSummary(ticker, { modules: ['assetProfile'] })
    sector = summary.assetProfile?.sector ?? null
    rateLimit.recordSuccess(OP_QUOTE_SUMMARY)
  } catch (err) {
    // Best-effort: sector is a nice-to-have; leave it null rather than failing the
    // overview. Still recorded as a failure — it is a real Yahoo call, and a throttle
    // that only reaches `quoteSummary` would otherwise be invisible to the detector.
    //
    // Exception: `yahoo-finance2` throws `FailedYahooValidationError` when the
    // `assetProfile` module simply isn't present for the symbol (e.g. ETFs/funds have
    // no asset profile at all) — that's an expected shape mismatch, not a sign of
    // throttling, and would otherwise trip the rate-limit heuristic on every ETF lookup.
    // It also isn't a "failed" lookup for caching purposes: the symbol genuinely has no
    // sector, so the blank result is correct and safe to cache for the full TTL.
    //
    // A `FailedYahooValidationError` that is NOT confined to `/assetProfile` (e.g. a
    // throttle/challenge page that fails schema validation broadly) is a real signal and
    // must still count toward the streak — see `isAssetProfileAbsentError`.
    logProviderError(PROVIDER, 'fetchOverview sector lookup failed', err)
    if (!isAssetProfileAbsentError(err)) {
      rateLimit.recordFailure(OP_QUOTE_SUMMARY)
      sectorFetchFailed = true
    }
  }

  return {
    name: quote.longName || quote.shortName || null,
    exchange: quote.fullExchangeName || quote.exchange || null,
    sector,
    currency: quote.currency ?? null,
    price,
    change,
    changePercent,
    sectorFetchFailed,
    dayLow: maybeNumber(quote.dayLow) ?? maybeNumber(quote.regularMarketDayLow),
    dayHigh: maybeNumber(quote.dayHigh) ?? maybeNumber(quote.regularMarketDayHigh),
  }
}

/**
 * Return ex-dividend events oldest-first, `[]` for a genuinely dividend-free symbol, or
 * `null` on a provider failure.
 *
 * `null` (failure) is distinct from `[]` (a successful fetch that found no dividend
 * events, e.g. an unknown ticker or a valid company that simply pays no dividends) —
 * matching the `null`-on-failure convention `fetchLatestPrice`/`fetchOverview`/
 * `fetchPriceHistory` already use. This is what lets `cachedFetch` fall back to a stale cache on failure instead of
 * silently overwriting good cached data with an empty list.
 */
export async function fetchDividends(ticker: string): Promise<DividendEvent[] | null> {
  let dividends: Array<{ date: Date; amount: number }> | undefined
  try {
    const result = await _internal.client.chart(ticker, {
      period1: new Date('1970-01-01T00:00:00.000Z'),
      interval: '1d',
      events: 'div',
    })
    dividends = result.events?.dividends
    rateLimit.recordSuccess(OP_CHART)
  } catch (err) {
    logProviderError(PROVIDER, 'fetchDividends failed', err)
    rateLimit.recordFailure(OP_CHART)
    return null
  }
  if (!dividends || dividends.length === 0) return []

  return [...dividends]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((d) => ({ exDate: d.date.toISOString().slice(0, 10), amount: d.amount }))
}
