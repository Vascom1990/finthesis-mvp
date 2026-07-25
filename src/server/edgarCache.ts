// Shared cache-aside flow for the EDGAR-backed API routes (statements, filings) — ports
// backend/main.py's `_edgar_cached` + `_cache_is_fresh` + `_rehydrate`.
//
// Resolves the CIK (a friendly 404 if the symbol isn't US-listed), serves a fresh cached
// payload when present, otherwise fetches, builds + validates the response, caches it,
// and returns it. If the fetch fails, a stale cache is served when available; otherwise a
// 404 with `noDataDetail(sym)`.
import type { ZodType } from 'zod'
import { settings } from './config'
import { ApiError } from './http-errors'
import { lookupCik } from './providers/secEdgar'
import { readPayload, writePayload, type StoreDb } from './store'

/** True if a cached payload stamped `asOf` is younger than `ttlMs`. */
export function cacheIsFresh(asOf: Date, ttlMs: number): boolean {
  return Date.now() - asOf.getTime() < ttlMs
}

/** Rebuild the response from cached JSON via `schema`, or `null` if the shape is stale. */
export function rehydrate<T>(schema: ZodType<T>, data: unknown): T | null {
  const result = schema.safeParse(data)
  return result.success ? result.data : null
}

/**
 * Read a symbol's cached payload unless mock mode is on. In mock mode a symbol may
 * already have real cached rows from prior live use of the same dev database
 * (e2e/README.md's "stale cache shadows mock data" gotcha) — bypassing the cache
 * entirely ensures mock mode always serves the provider's fixtures.
 */
export async function readCachedUnlessMock(db: StoreDb, symbol: string, payloadType: string) {
  return settings.mockProviders ? null : readPayload(db, symbol, payloadType)
}

export interface CachedFetchOptions<TFetched, TResponse> {
  db: StoreDb
  symbol: string
  payloadType: string
  /** `null` means the payload never goes stale once cached (e.g. an immutable filing). */
  ttlMs: number | null
  noDataDetail: string
  fetch: () => Promise<TFetched | null>
  build: (data: TFetched) => unknown
  /** Validates + orders the built response; also rehydrates cached JSON (a parse failure = stale-schema miss). */
  schema: ZodType<TResponse>
  source: string
}

/**
 * CIK-independent cache-aside core: serves a fresh cached payload when present,
 * otherwise fetches, builds + validates the response, caches it, and returns it. If the
 * fetch fails (returns `null`), a stale cache is served when available; otherwise a 404
 * with `noDataDetail`.
 */
export async function cachedFetch<TFetched, TResponse>(
  opts: CachedFetchOptions<TFetched, TResponse>,
): Promise<TResponse> {
  const cached = await readCachedUnlessMock(opts.db, opts.symbol, opts.payloadType)
  const freshCache =
    cached !== null && (opts.ttlMs === null || cacheIsFresh(cached.asOf, opts.ttlMs))
  if (freshCache) {
    const rehydrated = rehydrate(opts.schema, cached.data)
    if (rehydrated !== null) return rehydrated
    // Cached payload predates a schema change; fall through and refetch to replace it.
  }

  const data = await opts.fetch()
  if (data === null) {
    if (cached !== null) {
      const rehydrated = rehydrate(opts.schema, cached.data)
      if (rehydrated !== null) return rehydrated
    }
    throw new ApiError(404, opts.noDataDetail)
  }

  const built = opts.build(data)
  const response = opts.schema.parse(built)
  // Cache-aside: this GET populates the cache on a miss.
  await writePayload(opts.db, {
    symbol: opts.symbol,
    source: opts.source,
    payloadType: opts.payloadType,
    data: response,
  })
  return response
}

export interface EdgarCachedOptions<TFetched, TResponse> {
  db: StoreDb
  symbol: string
  payloadType: string
  ttlMs: number
  /** Names the feature in the unsupported-symbol message ("Financial statements", "SEC filings"). */
  label: string
  noDataDetail: (sym: string) => string
  fetch: (cik: string) => Promise<TFetched | null>
  build: (sym: string, cik: string, data: TFetched) => unknown
  /** Validates + orders the built response; also rehydrates cached JSON (a parse failure = stale-schema miss). */
  schema: ZodType<TResponse>
  source: string
}

/** CIK-resolving wrapper around {@link cachedFetch} for routes keyed by symbol + CIK. */
export async function edgarCached<TFetched, TResponse>(
  opts: EdgarCachedOptions<TFetched, TResponse>,
): Promise<TResponse> {
  const cik = await lookupCik(opts.symbol)
  if (cik === null) {
    throw new ApiError(
      404,
      `${opts.label} are available for US-listed symbols only; '${opts.symbol}' was not found in SEC EDGAR.`,
    )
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
