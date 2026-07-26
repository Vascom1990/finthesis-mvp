// CIK-resolving cache-aside wrapper for the EDGAR-backed API routes (statements,
// filings) — ports backend/main.py's `_edgar_cached`.
//
// Resolves the CIK (a friendly 404 if the symbol isn't US-listed), then delegates to the
// generic cache-aside core in `cacheAside.ts`.
import { ApiError } from './http-errors'
import { lookupCik } from './providers/secEdgar'
import { cachedFetch, type CachedFetchOptions } from './cacheAside'

export { cachedFetch, cacheIsFresh, rehydrate, readCachedUnlessMock } from './cacheAside'

/** The "unsupported symbol" 404 message shared by every EDGAR-backed route. */
export function edgarNotFoundMessage(label: string, sym: string): string {
  return `${label} are available for US-listed symbols only; '${sym}' was not found in SEC EDGAR.`
}

export interface EdgarCachedOptions<TFetched, TResponse> extends Omit<
  CachedFetchOptions<TFetched, TResponse>,
  'ttlMs' | 'noDataDetail' | 'fetch' | 'build'
> {
  ttlMs: number
  /** Names the feature in the unsupported-symbol message ("Financial statements", "SEC filings"). */
  label: string
  noDataDetail: (sym: string) => string
  fetch: (cik: string) => Promise<TFetched | null>
  build: (sym: string, cik: string, data: TFetched) => unknown
}

/** CIK-resolving wrapper around {@link cachedFetch} for routes keyed by symbol + CIK. */
export async function edgarCached<TFetched, TResponse>(
  opts: EdgarCachedOptions<TFetched, TResponse>,
): Promise<TResponse> {
  const cik = await lookupCik(opts.symbol)
  if (cik === null) {
    throw new ApiError(404, edgarNotFoundMessage(opts.label, opts.symbol))
  }

  return cachedFetch({
    db: opts.db,
    symbol: opts.symbol,
    payloadType: opts.payloadType,
    ttlMs: opts.ttlMs,
    noDataDetail: opts.noDataDetail(opts.symbol),
    source: opts.source,
    fetch: () => opts.fetch(cik),
    build: (data) => opts.build(opts.symbol, cik, data),
    schema: opts.schema,
  })
}
