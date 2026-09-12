# Proposal: provider-caching-rate-limits

## Why

GitHub issue #50: stay within free-tier provider limits and stay fast by serving from the
normalized store (`src/server/store.ts`) when data is fresh, and backing off when a
provider throttles. `news`, `filings`, `filings/sentiment`, and `statements` already do
this via `cachedFetch`/`edgarCached` (`src/server/cacheAside.ts`, `src/server/edgarCache.ts`);
`price`, `history`, `overview`, and `dividends` call Yahoo Finance directly on every
request with no caching, and no provider anywhere detects a rate-limit or retries with
backoff. See `context.md` for the gray-area decisions (TTL values, search's exclusion,
live-route-vs-ingestion retry split, per-provider detection precision) that shape the
requirements below.

This is a new capability area — no `docs/specs/capabilities/*.md` exists yet for provider
data-fetching; its spec file (`docs/specs/capabilities/provider-caching.md`) is created at
Sync, not here.

## ADDED Requirements

### REQ-pcrl-001: Price endpoint cache-aside
`GET /api/price/{ticker}` serves a cached price when fresh (TTL 2 minutes) instead of
calling Yahoo Finance on every request; on a cache miss or stale entry it fetches, caches,
and returns the fresh value; on a fetch failure it falls back to a stale cache if one
exists, otherwise today's `404`.

#### Scenario: fresh cache is served without a provider call
- **Given** a cached `price` payload for `AAPL` written less than 2 minutes ago
- **When** `GET /api/price/AAPL` is requested
- **Then** the response returns the cached price and `fetchLatestPrice` is not called

#### Scenario: stale cache triggers a refetch
- **Given** a cached `price` payload for `AAPL` written more than 2 minutes ago
- **When** `GET /api/price/AAPL` is requested and the provider returns a new price
- **Then** the response returns the new price and the store is updated with the new value
  and a fresh `asOf`

#### Scenario: provider failure falls back to stale cache
- **Given** a cached `price` payload for `AAPL` written more than 2 minutes ago
- **When** `GET /api/price/AAPL` is requested and the provider call fails (rate-limited or
  otherwise)
- **Then** the response returns the stale cached price rather than a `404`

### REQ-pcrl-002: History endpoint cache-aside, period-qualified
`GET /api/history/{ticker}?period=` serves a cached OHLC series when fresh (TTL 1 hour)
instead of calling Yahoo Finance on every request. Each `period` token (`1D`/`1W`/`1M`/
`6M`/`1Y`/`YTD`/`MAX`) is cached under its own key so one period's cached response never
answers a request for a different period.

#### Scenario: one period's cache doesn't leak into another's request
- **Given** a fresh cached history payload for `AAPL` under period `1M`
- **When** `GET /api/history/AAPL?period=1Y` is requested
- **Then** the provider is called for the `1Y` series (the `1M` cache entry is not reused)

#### Scenario: fresh cache is served without a provider call
- **Given** a cached history payload for `AAPL` under period `1M` written less than 1 hour
  ago
- **When** `GET /api/history/AAPL?period=1M` is requested
- **Then** the response returns the cached series and `fetchPriceHistory` is not called

### REQ-pcrl-003: Overview endpoint cache-aside
`GET /api/overview/{symbol}` serves a cached overview when fresh (TTL 15 minutes) instead
of calling Yahoo Finance on every request, with the same stale-on-fetch-failure and
refetch-on-stale behavior as REQ-pcrl-001.

#### Scenario: fresh cache is served without a provider call
- **Given** a cached `overview` payload for `AAPL` written less than 15 minutes ago
- **When** `GET /api/overview/AAPL` is requested
- **Then** the response returns the cached overview and `fetchOverview` is not called

### REQ-pcrl-004: Dividends endpoint cache-aside
`GET /api/dividends/{symbol}` serves a cached dividend list when fresh (TTL 24 hours)
instead of calling Yahoo Finance on every request, with the same stale-on-fetch-failure and
refetch-on-stale behavior as REQ-pcrl-001. An empty dividend list is itself a valid,
cacheable result (unchanged from today's "no dividends is not an error" contract) — a
genuinely-empty successful fetch is distinguished from a failed fetch (see MODIFIED
requirement below) so a transient failure can never overwrite a good cache with an empty
one.

#### Scenario: fresh cache is served without a provider call
- **Given** a cached `dividends` payload for `AAPL` written less than 24 hours ago
- **When** `GET /api/dividends/AAPL` is requested
- **Then** the response returns the cached dividend list and `fetchDividends` is not called

#### Scenario: provider failure falls back to stale cache instead of caching empty
- **Given** a cached `dividends` payload for `AAPL` written more than 24 hours ago with a
  non-empty dividend list
- **When** `GET /api/dividends/AAPL` is requested and the provider call fails (rate-limited
  or otherwise)
- **Then** the response returns the stale cached (non-empty) dividend list, and the stale
  cache is **not** overwritten with an empty list

#### Scenario: a genuinely dividend-free symbol still caches as empty
- **Given** no cached `dividends` payload exists for `ZERODIV`
- **When** `GET /api/dividends/ZERODIV` is requested and the provider successfully returns
  no dividend events
- **Then** the response returns `200` with an empty dividend list, and that empty result is
  written to the cache

### REQ-pcrl-005: Finnhub rate-limit detection (explicit)
A Finnhub HTTP `429` response is classified as a rate-limit condition, distinguishable from
other transport/parse failures, without changing `fetchCompanyNews`'s existing "never
throws, `null` on any failure" contract for its live-route caller.

#### Scenario: a 429 is logged as a rate-limit, not a generic failure
- **Given** Finnhub responds with HTTP `429` to a `company-news` request
- **When** `fetchCompanyNews` is called
- **Then** it returns `null` (unchanged contract) and the failure is logged/classified as
  a rate-limit condition, distinct from a transport error or malformed body

### REQ-pcrl-006: Yahoo Finance / SEC EDGAR rate-limit detection (heuristic)
Since neither Yahoo Finance (unofficial API, undocumented status codes) nor SEC EDGAR (no
hard limit, fair-use policy only) exposes a formal rate-limit signal, repeated/bursty
failures from either are classified as a possible rate-limit condition for backoff
purposes, distinguishable in logs from a one-off transport failure.

#### Scenario: a burst of consecutive Yahoo failures is flagged
- **Given** `fetchLatestPrice` fails 3 times in a row for different tickers within a short
  window
- **When** the 3rd failure occurs
- **Then** it is logged/classified as a possible rate-limit condition, not merely another
  generic provider error

### REQ-pcrl-007: Backoff + retry in the Yahoo price ingestion batch job
`ingestYfinancePrices` (`src/server/ingestion.ts`) retries a per-ticker price fetch with
exponential backoff when a rate-limit condition (REQ-pcrl-006) is detected, up to a bounded
retry count, before counting that ticker as skipped. Live routes (REQ-pcrl-001..004) do
**not** retry inline — a rate-limited or failed fetch there falls straight through to the
existing stale-cache/empty-result path, unchanged.

#### Scenario: a rate-limited ticker is retried before being skipped
- **Given** `fetchLatestPrice` for `MSFT` is rate-limited on the first attempt during a
  batch run
- **When** the batch retries with backoff and the second attempt succeeds
- **Then** `MSFT`'s price is written to the store and it counts toward `written`, not
  `skipped`

#### Scenario: exhausting retries still skips gracefully
- **Given** `fetchLatestPrice` for `MSFT` is rate-limited on every retry attempt
- **When** the batch exhausts its bounded retry count
- **Then** `MSFT` counts toward `skipped` (unchanged failure contract) and the batch
  continues to the next ticker

## MODIFIED Requirements

### `fetchDividends` distinguishes failure from genuine emptiness
**Previously:** `fetchDividends` (`src/server/providers/yahooFinance.ts`) returns `[]` for
both a provider failure and a genuinely dividend-free symbol — the two are
indistinguishable to any caller.
**Now:** `fetchDividends` returns `null` on a provider failure (transport error, timeout,
malformed response) and `[]` only for a successful fetch that found no dividend events —
matching the `null`-on-failure convention `fetchLatestPrice`/`fetchOverview` already use.
This is what makes REQ-pcrl-004's stale-fallback scenario possible: `cachedFetch` only
treats a `null` fetch result as a failure eligible for stale-cache fallback, so without
this change a failure and a real empty result were indistinguishable and a transient
failure would silently overwrite good cached data with an empty list.

#### Scenario: a provider failure returns null, not an empty list
- **Given** the Yahoo Finance client throws on a `fetchDividends` call
- **When** `fetchDividends('AAPL')` is called
- **Then** it returns `null`, not `[]`

#### Scenario: a genuinely dividend-free symbol still returns an empty list
- **Given** the Yahoo Finance client successfully returns zero dividend events for a symbol
- **When** `fetchDividends` is called for that symbol
- **Then** it returns `[]`, distinguishable from the failure case's `null`

### Provider HTTP transport (`src/server/httpClient.ts`)
**Previously:** `fetchWithTimeout`/`fetchJson` collapse any non-2xx response, transport
failure, or timeout to `null`, discarding the HTTP status code entirely.
**Now:** The transport layer preserves enough information (e.g. the status code) for a
caller to distinguish a `429` from other non-2xx failures, without changing the existing
`null`-on-failure contract for callers that don't need that distinction (Finnhub is the
only current caller that needs it, for REQ-pcrl-005).

#### Scenario: a 429 is distinguishable from a 500 by the caller
- **Given** a provider responds with HTTP `429`
- **When** `fetchWithTimeout`/`fetchJson` is called
- **Then** the caller can determine the response was a `429` specifically, not just "a
  failure"

#### Scenario: existing callers unaffected
- **Given** any current caller of `fetchJson` that only checks for `null`
- **When** a non-2xx response occurs
- **Then** it still observes `null`, exactly as before
