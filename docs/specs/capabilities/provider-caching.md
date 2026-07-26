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
  User-Agent policy). `RateLimitTracker` (`src/server/rateLimit.ts`) tracks consecutive
  failures per provider name (`yahooFinance`, `secEdgar`); the 3rd consecutive failure is
  classified and logged as a possible rate-limit condition. A success resets the streak.
  This is a soft, in-memory signal for logging/backoff purposes, not a hard circuit
  breaker — it carries no state across a process restart.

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
  `skipped`. The retry predicate treats any failure as retry-eligible (not gated on
  `RateLimitTracker`'s streak) — `fetchLatestPrice`'s `number | null` return has no channel
  to carry the tracker's internal streak state across the call boundary, and retrying from
  the very first failure is what an isolated rate-limited ticker actually needs (see
  `docs/specs/STATE.md` AD-003 and the archived change's validation.md for the full
  reasoning).
- **Finnhub and SEC EDGAR have no batch/background caller today** — they're only invoked
  from live routes. They get rate-limit *detection* (above) but no retry path, since one
  would have nowhere to run under the live-routes-fail-fast rule. Adding a batch ingestion
  job for either is separate, future scope (see `docs/specs/STATE.md` AD-003).

## `fetchDividends`'s failure/emptiness contract

`fetchDividends` (`src/server/providers/yahooFinance.ts`) returns `null` on a provider
failure (transport error, timeout, malformed response) and `[]` only for a successful fetch
that found no dividend events — matching the `null`-on-failure convention
`fetchLatestPrice`/`fetchOverview`/`fetchPriceHistory` (via its route-layer
empty-means-null mapping) already use. This is what lets the dividends route's
`cachedFetch` call distinguish "nothing to cache yet, fetch failed" (fall back to stale, or
`onMiss` if no cache exists) from "fetch succeeded, this symbol just has no dividends"
(cache the empty result).
