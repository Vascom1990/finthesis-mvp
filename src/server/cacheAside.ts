// Generic cache-aside flow shared by every cached API route (EDGAR-backed and
// otherwise) — ports backend/main.py's `_cache_is_fresh` + `_rehydrate`.
//
// Serves a fresh cached payload when present, otherwise fetches, builds + validates the
// response, caches it, and returns it. If the fetch fails, a stale cache is served when
// available; otherwise `onMiss` (default: throw a 404 with `noDataDetail`).
import type { ZodType } from 'zod'
import { settings } from './config'
import { ApiError } from './http-errors'
import { logger } from './logger'
import { clearNegative, isNegativelyCached, recordNegative } from './negativeCache'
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
  /** 404 detail when the fetch fails with no usable cache. Defaults to a generic message;
   *  irrelevant when `onMiss` is supplied, since that runs instead of the 404 path. */
  noDataDetail?: string
  fetch: () => Promise<TFetched | null>
  build: (data: TFetched) => unknown
  /** Validates + orders the built response; also rehydrates cached JSON (a parse failure = stale-schema miss). */
  schema: ZodType<TResponse>
  source: string
  /**
   * Called instead of throwing a 404 when `fetch()` returns `null` and no usable cache
   * exists (e.g. news's "unknown symbol is a quiet feed, not an error" contract).
   */
  onMiss?: () => TResponse
  /**
   * Gate on whether a freshly-fetched result is safe to cache, given the raw fetched
   * data (before `build()`/schema validation). Defaults to always caching. Use this when
   * a successful fetch can still be partial (e.g. overview's sector lookup failing
   * independently of the main quote) — the request still gets its full response, but the
   * next request retries instead of serving the gap for the whole TTL window.
   */
  shouldCache?: (data: TFetched) => boolean
  /**
   * Opt in to negative caching: after a failed lookup (`fetch()` returning `null`), skip
   * the provider for this many ms and take the same failure path again. Omitted = off,
   * which keeps the EDGAR/news callers refetching on every request as before.
   * Process-local — see `negativeCache.ts`.
   */
  negativeTtlMs?: number
}

/** Cache key for both the single-flight map and the negative cache, matching the store's
 *  own `(symbol, payload_type)` uniqueness. */
function cacheKey(payloadType: string, symbol: string): string {
  return `${payloadType}:${symbol}`
}

/**
 * Cache-aside core: serves a fresh cached payload when present, otherwise fetches,
 * builds + validates the response, caches it, and returns it. If the fetch fails
 * (returns `null`), a stale cache is served when available; otherwise `onMiss()` if
 * given, else a 404 with `noDataDetail`.
 *
 * Single-flight per `(payloadType, symbol)`: concurrent calls for the same key share one
 * execution, so a burst of requests for a cold symbol makes one provider call, not N.
 */
// In-flight cache-aside operations, keyed the same way the store row is. Without this,
// N concurrent requests for the same cold or stale symbol each miss the cache and each
// call the provider — the burst the TTL exists to prevent. Followers await the leader's
// promise (and its rejection) instead, so one provider call serves the whole burst.
// In-process only, which matches the single-instance deployment the ingestion scheduler
// already assumes.
const inFlight = new Map<string, Promise<unknown>>()

export async function cachedFetch<TFetched, TResponse>(
  opts: CachedFetchOptions<TFetched, TResponse>,
): Promise<TResponse> {
  const key = cacheKey(opts.payloadType, opts.symbol)
  const existing = inFlight.get(key) as Promise<TResponse> | undefined
  if (existing !== undefined) return existing

  const run = runCachedFetch(opts)
  const tracked = run.finally(() => {
    inFlight.delete(key)
  })
  inFlight.set(key, tracked)
  return tracked
}

/**
 * `readCachedUnlessMock`, but a DB blip on the read degrades to "no cache" (`null`)
 * instead of throwing — a cache read failure shouldn't turn a request into a 500 when
 * `fetch()` could just serve it directly.
 */
async function readCachedSafely<TFetched, TResponse>(
  opts: CachedFetchOptions<TFetched, TResponse>,
): ReturnType<typeof readCachedUnlessMock> {
  try {
    return await readCachedUnlessMock(opts.db, opts.symbol, opts.payloadType)
  } catch (err) {
    logger.error('cacheAside: cache read failed, falling through to fetch', {
      payloadType: opts.payloadType,
      symbol: opts.symbol,
      error: err instanceof Error ? err.message : String(err),
    })
    return null
  }
}

async function runCachedFetch<TFetched, TResponse>(
  opts: CachedFetchOptions<TFetched, TResponse>,
): Promise<TResponse> {
  const cached = await readCachedSafely(opts)
  const freshCache =
    cached !== null && (opts.ttlMs === null || cacheIsFresh(cached.asOf, opts.ttlMs))
  if (freshCache) {
    const rehydrated = rehydrate(opts.schema, cached.data)
    if (rehydrated !== null) return rehydrated
    // Cached payload predates a schema change; fall through and refetch to replace it.
  }

  // Negative cache: a recent failure for this key means the provider is skipped and the
  // failure path below is taken again, unchanged — including the stale-cache fallback, so
  // a negative entry never hides a payload the uncached failure would have served.
  const key = cacheKey(opts.payloadType, opts.symbol)
  const negativeHit = opts.negativeTtlMs !== undefined && isNegativelyCached(key)
  const data = negativeHit ? null : await opts.fetch()
  if (data === null) {
    // Only a real failed call (re)opens the window. Recording on a negative hit too
    // would let a client polling faster than the TTL pin the entry open forever, so the
    // symbol would never be retried.
    if (!negativeHit && opts.negativeTtlMs !== undefined) {
      recordNegative(key, opts.negativeTtlMs)
    }
    if (cached !== null) {
      const rehydrated = rehydrate(opts.schema, cached.data)
      if (rehydrated !== null) return rehydrated
    }
    if (opts.onMiss) return opts.onMiss()
    throw new ApiError(404, opts.noDataDetail ?? `No data found for '${opts.symbol}'.`)
  }

  // A success closes any window this key still had open (it can only linger if the entry
  // expired between the check above and here).
  if (opts.negativeTtlMs !== undefined) clearNegative(key)

  const built = opts.build(data)
  const response = opts.schema.parse(built)
  // Cache-aside: this GET populates the cache on a miss — unless the caller flags this
  // particular fetch as unsafe to cache (e.g. a partial result from a sub-fetch failure).
  if (opts.shouldCache === undefined || opts.shouldCache(data)) {
    try {
      await writePayload(opts.db, {
        symbol: opts.symbol,
        source: opts.source,
        payloadType: opts.payloadType,
        data: response,
      })
    } catch (err) {
      // A DB blip on the cache write shouldn't turn a good response into a 500 — log and
      // still return the freshly-built response; the next request just refetches.
      logger.error('cacheAside: cache write failed, serving the fresh response anyway', {
        payloadType: opts.payloadType,
        symbol: opts.symbol,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return response
}
