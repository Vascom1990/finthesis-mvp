# Provider caching & rate-limit handling

Covers how the app's `/api/...` routes and background ingestion job interact with the three
external data providers (Yahoo Finance, SEC EDGAR, Finnhub) with respect to caching and
rate limits. Complements (doesn't duplicate) the general cache-aside mechanics owned by
`src/server/cacheAside.ts`/`src/server/edgarCache.ts` and the normalized store owned by
`src/server/store.ts`.

## Cache-aside coverage per route

Every `GET /api/...` route that calls a provider serves a cached payload from the store
(`src/server/store.ts`) when fresh, via `cachedFetch` (`src/server/cacheAside.ts`) or
`edgarCached` (`src/server/edgarCache.ts`). On a cache miss or stale entry, it fetches,
builds + validates the response, writes it to the store, and returns it. On a provider
failure, it falls back to a stale cache when one exists.

| Route | `payloadType` | TTL | Provider | Empty-result contract |
|---|---|---|---|---|
| `GET /api/price/{ticker}` | `price` | 2 min | `yfinance` | `404` if no data and no cache |
| `GET /api/history/{ticker}?period=` | `history:{period}` (period-qualified — each period is an independent cache entry) | 1 hour | `yfinance` | `404` if no data and no cache |
| `GET /api/overview/{symbol}` | `overview` | 15 min | `yfinance` | `404` if no data and no cache |
| `GET /api/dividends/{symbol}` | `dividends` | 24 hours | `yfinance` | `200 {dividends: []}` — never `404`; a genuinely dividend-free symbol and "no cache + fetch failed" both surface as an empty list, but a fetch failure with an existing (non-empty) cache falls back to that stale cache rather than caching an empty overwrite |
| `GET /api/news/{symbol}` | `news` | 30 min | `finnhub` | `200 {news: []}` — never `404` |
| `GET /api/filings/{symbol}` | `filings` | 24 hours | `sec_edgar` | see `edgarCache.ts` |
| `GET /api/filings/{symbol}/sentiment/{accession}` | n/a (derived from `filings`) | n/a | `sec_edgar` | see `edgarCache.ts` |
| `GET /api/statements/{symbol}` | `statements` | 24 hours | `sec_edgar` | `404` if no data and no cache |
| `GET /api/search?q=` | — (not cached) | — | `yfinance` | Free-text query doesn't fit the `(symbol, payloadType)` store key; only rate-limit detection applies, no TTL cache |

Concurrent requests for the same `(payloadType, symbol)` share one execution
(single-flight in `cachedFetch`), so a burst of requests for a cold or stale symbol makes
one provider call rather than N. In-process only, matching the single-instance deployment
the ingestion scheduler already assumes.

Where more than one caller writes the same `payloadType`, they all write through one
helper whose output is validated by the schema the read path rehydrates with — see
`src/server/priceCache.ts` (`writePricePayload`), used by the price route's `cachedFetch`,
`POST /api/price/{ticker}/snapshot` and `ingestYfinancePrices`. A row written in any other
shape fails `safeParse` on read and is silently unusable: it serves neither a fresh hit nor
the stale-cache fallback (`docs/specs/STATE.md` AD-004).

For any route with a `404`/stale-fallback failure contract, a provider function's
`null` return means "failure — fall back to stale cache or 404"; a non-`null` return
(including an empty array where that's a valid result, e.g. `fetchDividends`) is treated
as a successful fetch and is written to the cache. Provider functions must not collapse
"failed" and "genuinely empty" into the same sentinel where the route needs to distinguish
them (see `fetchDividends`'s contract below) — doing so lets a transient failure silently
overwrite good cached data with an empty result.

## Rate-limit detection

Detection precision matches what each provider actually documents — no provider is given a
false-precision signal it doesn't expose (see `docs/specs/STATE.md` AD-001):

- **Finnhub**: explicit. An HTTP `429` response (surfaced via `fetchJsonWithStatus` in
  `src/server/httpClient.ts`, checked with `isRateLimitStatus` in `src/server/rateLimit.ts`)
  is classified and logged as a rate-limit condition, distinct from other failures. The
  `fetchCompanyNews` contract is unchanged by this — it still returns `null` on any
  failure; only the internal logging/classification is new.
- **Yahoo Finance and SEC EDGAR**: heuristic. Neither exposes a documented rate-limit
  status (Yahoo is an unofficial API; SEC EDGAR has no hard limit, only a fair-use
  User-Agent policy). `createProviderRateLimit` (`src/server/rateLimit.ts`) tracks two
  consecutive-failure streaks and classifies a possible rate limit when *either* crosses
  `RATE_LIMIT_STREAK_THRESHOLD` (3):

  | Streak | Key | Catches |
  |---|---|---|
  | Per-operation | `${provider}:${op}` — e.g. `yahooFinance:quote` | A throttle concentrated on one endpoint, even while a busier endpoint keeps succeeding |
  | Provider-wide | `${provider}` | A throttle spread thinly across endpoints, none of which reaches the threshold alone |

  Neither subsumes the other, and using only one leaves a real blind spot — see
  `docs/specs/STATE.md` AD-005. A success resets both streaks for that op. This is a soft,
  in-memory signal, not a hard circuit breaker — no state survives a process restart.

  The classification is *readable*, not just logged: `isYahooLikelyRateLimited(op?)` and
  `isSecEdgarLikelyRateLimited(op?)` expose it so callers can react (see Backoff/retry).

## Backoff/retry

Retry-with-backoff (`withBackoff` in `src/server/rateLimit.ts`) only runs inside background
batch jobs, never on a live user-facing route (see `docs/specs/STATE.md` AD-002):

- **Live routes** (`price`, `history`, `overview`, `dividends`, `news`, `filings`,
  `statements`) never retry inline. A rate-limited or otherwise-failed fetch falls straight
  through to the existing stale-cache-or-empty/`404` fallback — a user waiting on a request
  doesn't pay multi-attempt backoff latency for a freshness gain they didn't ask for.
- **`ingestYfinancePrices`** (`src/server/ingestion.ts`, the only batch/background job with
  a provider caller today) wraps each ticker's `fetchLatestPrice` call in `withBackoff`,
  retrying a bounded number of times with exponential delay before counting that ticker as
  `skipped`. Two refinements keep the retry from working against the goal
  (`docs/specs/STATE.md` AD-006):
  - While `isYahooLikelyRateLimited('quote')` holds, the base delay is widened by
    `INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER` rather than retrying on the normal
    schedule into a provider that is already pushing back.
  - A ticker that fails every attempt of 3 consecutive batches (delisted, or mistyped in
    `TRACKED_TICKERS` — indistinguishable from a throttled call by return value alone)
    stops spending its retry budget until one clean fetch earns it back.

  `withBackoff` jitters each delay to a random point in `[0.5, 1)` of the exponential
  ceiling, and accepts an `AbortSignal` so a shutdown isn't held by a sleeping batch.
- **Finnhub and SEC EDGAR have no batch/background caller today** — they're only invoked
  from live routes. They get rate-limit *detection* (above) but no retry path, since one
  would have nowhere to run under the live-routes-fail-fast rule. Adding a batch ingestion
  job for either is separate, future scope (see `docs/specs/STATE.md` AD-003).

## `fetchDividends`'s failure/emptiness contract

`fetchDividends` and `fetchPriceHistory` (`src/server/providers/yahooFinance.ts`) each
return `null` on a provider failure (transport error, timeout, malformed response) and `[]`
only for a successful fetch that found nothing — matching the `null`-on-failure convention
`fetchLatestPrice`/`fetchOverview` already use. `fetchPriceHistory` returning `null`
directly (rather than relying on a route-layer empty-means-null mapping) is what makes the
rule above hold at the provider layer instead of by coincidence; the history route still
maps its own `[]` to a 404, which is that route's contract, not the provider's. This is what lets the dividends route's
`cachedFetch` call distinguish "nothing to cache yet, fetch failed" (fall back to stale, or
`onMiss` if no cache exists) from "fetch succeeded, this symbol just has no dividends"
(cache the empty result).
