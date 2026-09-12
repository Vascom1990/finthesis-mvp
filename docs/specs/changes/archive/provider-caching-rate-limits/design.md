# Design: provider-caching-rate-limits

## Architecture

Three new/changed pieces, all additive to existing patterns already proven by `news`/
`statements`:

1. **Cache-aside wiring** (REQ-pcrl-001..004) — no new abstraction. `price`, `history`,
   `overview`, `dividends` routes switch from calling their provider function directly to
   calling the existing `cachedFetch()` (`src/server/cacheAside.ts`), exactly as `news.ts`
   already does. Nothing in `cacheAside.ts` itself changes.
2. **Rate-limit classification** (REQ-pcrl-005, REQ-pcrl-006) — new module
   `src/server/rateLimit.ts`. Two independent mechanisms because the two provider classes
   expose different signals:
   - Explicit: `isRateLimitStatus(status) => status === 429`, fed by a status code the
     transport layer now surfaces (see MODIFIED requirement below).
   - Heuristic: `RateLimitTracker` — a per-provider in-memory consecutive-failure counter.
     `recordFailure(provider)` / `recordSuccess(provider)`; a streak crossing a threshold
     (3) logs a `possible rate limit` classification distinct from a one-off failure.
     Success resets the streak. No persistence needed — this is a soft signal for logging/
     backoff decisions, not a hard circuit breaker with cross-restart state.
3. **Bounded backoff/retry** (REQ-pcrl-007) — new helper `withBackoff()` in
   `src/server/rateLimit.ts` alongside the classifier (same module, since retry policy and
   rate-limit classification are two halves of one concern). Generic: takes an async thunk,
   a `retries` count, and a base delay; retries with exponential backoff
   (`baseDelayMs * 2^attempt`) only when the thunk's failure is classified as a rate-limit
   condition (via the heuristic tracker for Yahoo). Wired into
   `ingestYfinancePrices` only — the batch job's per-ticker loop wraps `fetchLatestPrice` in
   `withBackoff`. No other call site uses it (see context.md's "Backoff/retry reach across
   providers" decision).

## Decisions

### Preserving HTTP status through the shared transport
**Chosen:** Add `fetchWithStatus()` alongside the existing `fetchWithTimeout()` in
`httpClient.ts`, returning `{ status: number | null; response: Response | null }` (`status`
is `null` for a transport failure/timeout, since no HTTP response exists to read a code
from). Add `fetchJsonWithStatus()` analogously. `fetchWithTimeout`/`fetchJson` are
untouched — every existing caller (Yahoo's client library doesn't go through this module at
all; SEC EDGAR's `httpGetText` does) keeps its current `null`-on-failure contract exactly as
today. Only `finnhub.ts` switches to the `*WithStatus` variant, since it's the only caller
that needs to distinguish a `429`.
**Alternatives considered:** Changing `fetchWithTimeout`'s return shape in place — rejected,
it would ripple into every current caller (`secEdgar.ts`'s `httpGetText`) for a distinction
only Finnhub needs. Throwing a typed error on non-2xx — rejected, it breaks the module's
documented "never throws" contract that other callers rely on.
**Traces to:** REQ-pcrl-005, the "Provider HTTP transport" MODIFIED requirement.

### Rate-limit classification as a separate module, not inline per-provider
**Chosen:** One shared `src/server/rateLimit.ts` used by `finnhub.ts` (explicit),
`yahooFinance.ts` (heuristic), and `secEdgar.ts` (heuristic), plus the `withBackoff` helper
consumed by `ingestion.ts`.
**Alternatives considered:** Duplicating a small counter inline in each provider module —
rejected, three copies of the same streak-counting logic is exactly the "three similar
lines vs. premature abstraction" case that tips toward sharing once a third consumer
(SEC EDGAR) needs the identical heuristic.
**Traces to:** REQ-pcrl-005, REQ-pcrl-006, REQ-pcrl-007.

### History cache key includes the period token
**Chosen:** `payloadType: \`history:${period}\`` (e.g. `history:1M`, `history:YTD`) — each
period is a fully independent cache entry. Fits the existing `payload_type varchar(32)`
column with room to spare (longest: `history:` + `MAX`/`YTD` = 11 chars).
**Alternatives considered:** A single `history` payload type storing all periods together
in one JSON blob — rejected, it would mean any single period's request triggers a refetch
of every period (defeats the TTL's purpose) and complicates the schema validated by
`HistoryResponseSchema`, which models one period's response, not a multi-period bundle.
**Traces to:** REQ-pcrl-002.

### Search stays uncached, detection-only
**Chosen:** `searchSymbols` (in `yahooFinance.ts`) participates in the same heuristic
`RateLimitTracker` as the other Yahoo functions (they share the `yahooFinance` provider
name) but gets no `cachedFetch` wiring — no code change to `search.ts` beyond nothing, since
the tracker attaches at the provider-module level, not per-route.
**Traces to:** context.md's "Search endpoint caching" decision.

## Data flow

**Cached routes (price/history/overview/dividends), post-change:**
```
Route handler → cachedFetch({ db, symbol, payloadType, ttlMs, fetch: providerFn, ... })
  → cache fresh?  → yes → return cached (provider never called)
                  → no  → call providerFn()
                             → success → build + validate + writePayload → return
                             → failure (incl. rate-limited) → stale cache exists?
                                                                 → yes → return stale
                                                                 → no  → today's 404/onMiss
```
This is the existing `cachedFetch` control flow, unchanged — only the four route handlers
now call into it.

**Yahoo ingestion batch, post-change:**
```
ingestYfinancePrices loop (per ticker)
  → withBackoff(() => fetchLatestPrice(ticker), { retries: N, baseDelayMs })
       → attempt fails + RateLimitTracker says "rate-limited" → wait backoff delay → retry
       → attempt fails, not rate-limited, or retries exhausted → bubble up as today's failure
  → success → writePayload, written++
  → exhausted → skipped++ (unchanged contract)
```

**Finnhub 429 path:**
```
fetchCompanyNews → fetchJsonWithStatus(url)
  → status === 429 → classify as rate-limit (logged), return null (unchanged contract)
  → other non-2xx/transport failure → classify as generic failure (logged), return null
  → 2xx → normalize as today
```

## Constitution check

No `docs/specs/constitution.md` exists in this project yet — skipped.
