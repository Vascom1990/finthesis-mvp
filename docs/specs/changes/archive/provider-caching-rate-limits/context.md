# Context: provider-caching-rate-limits

## Decisions

### Cache TTLs for the currently-uncached payload types
**Decision:** price = 2 min, history = 1 hour, overview = 15 min, dividends = 24 hours.
**Rationale:** Matched to data volatility — price quotes move continuously, daily OHLC
candles only close once a day, overview blends a quote with slow-moving profile fields,
dividend events change rarely. Mirrors the precedent already set by `news` (30 min) and
`statements`/`filings` (24h) in `cacheAside.ts`/`edgarCache.ts`.

### Search endpoint caching
**Decision:** Do not add store caching for `/api/search`. Only add rate-limit detection
(shared with the rest of `yahooFinance.ts`) — no TTL cache entry.
**Rationale:** The cache store is keyed by `(symbol, payloadType)`; search is keyed by a
free-text query, not a ticker. Force-fitting it (e.g. normalized query as a pseudo-symbol)
would pollute the store with non-ticker keys for an open-ended key space with poor hit
rates. Out of scope for this change.

### Retry/backoff scope: live routes vs. background ingestion
**Decision:** Live, user-facing API routes fail fast on a rate-limit signal — no inline
retry-with-delay. They fall back to the existing stale-cache-or-empty behavior
(`cachedFetch` already does this on any fetch failure). Backoff + retry only runs inside
`ingestion.ts`'s batch job, where added latency doesn't block a user waiting on a request.
**Rationale:** Retrying inline on a live request trades response latency for a small
freshness gain that a user actively waiting on a page load shouldn't pay for; a background
batch job has no such deadline pressure.

### Backoff/retry reach across providers
**Decision:** Ship a shared, reusable `withBackoff()`-style helper plus rate-limit
detection for all three providers now. Wire the helper into `ingestion.ts`'s existing
Yahoo price batch job (its only current batch caller). Finnhub and SEC EDGAR get
rate-limit **detection** (their failures are classified and logged as rate-limit vs. other
failures) but no live retry, since neither has a batch/background caller today — only live
routes call them, and live routes fail fast per the decision above.
**Rationale:** Building batch ingestion jobs for Finnhub news and SEC EDGAR filings is a
meaningfully larger, separate scope (new cron jobs, new tracked-ticker batch-fetch loops)
not covered by this ticket's acceptance criteria. Flagged as a natural follow-up once a
batch caller exists for those providers.

### Rate-limit detection precision per provider
**Decision:** Finnhub gets explicit HTTP 429 detection (Finnhub's free tier documents this
status). Yahoo Finance (unofficial API, no documented status codes) and SEC EDGAR (no hard
rate limit, fair-use User-Agent policy only) get heuristic detection — repeated/bursty
failures are treated as a possible rate-limit condition for backoff purposes, since no
formal signal exists.
**Rationale:** Match detection precision to what each provider actually exposes rather than
inventing a false-precision signal for providers that don't document one.

## Design implication carried forward

`fetchWithTimeout`/`fetchJson` (`src/server/httpClient.ts`) currently collapse any non-2xx
response to `null`, discarding the status code — this must change (or gain a variant) for
Finnhub's explicit 429 detection to be possible at all. Flagged for Design.

`history`'s payload varies by `period` query param (`1D`/`1W`/.../`MAX`) but the cache store
key is `(symbol, payloadType)` only — caching it as a single `payloadType: 'history'` would
let one period's cached response leak into another's request. Needs a period-qualified
payload type (e.g. `history:1M`). Flagged for Design.
