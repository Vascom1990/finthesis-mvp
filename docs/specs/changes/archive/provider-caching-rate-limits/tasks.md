# Tasks: provider-caching-rate-limits

## Wave plan
- Wave 1 (no dependencies): Task 1, Task 2, Task 6, Task 7, Task 8, Task 9
- Wave 2 (depend on Wave 1): Task 3, Task 4, Task 5
- Wave 3 (depends on Wave 2): Task 10

**Update (post-Batch-A):** Batch A's worker surfaced a real staleness gap — `fetchDividends`
had no way to distinguish a provider failure from a genuinely-empty result, so a transient
failure would overwrite good cached data with an empty list under `cachedFetch`. Added
Task 11 to fix it (see proposal.md's amended REQ-pcrl-004 and new MODIFIED requirement).
`fetchPriceHistory`/history did NOT have this bug in practice — Task 7's implementation
already maps an empty result to `null` at the route layer, which routes through
`cachedFetch`'s existing stale-fallback path, so no fix is needed there.

11 tasks total, exceeds the ~7-task single-batch threshold — packed into two worker
batches along whole-wave boundaries:
- **Batch A:** Wave 1 (6 tasks) — complete
- **Batch B:** Wave 2 + Wave 3 + Task 11 (5 tasks)

### Task 1: Add status-preserving fetch variants to httpClient
- **Files:** `src/server/httpClient.ts`, `src/server/httpClient.test.ts`
- **Verification:** New `fetchWithStatus`/`fetchJsonWithStatus` return `{ status, response }`
  / `{ status, data }` with `status: 429` on a 429 response and `status: null` on a
  transport failure/timeout; existing `fetchWithTimeout`/`fetchJson` behavior and tests are
  unchanged. Traces to the "Provider HTTP transport" MODIFIED requirement's two scenarios.
- **Depends on:** none
- **Wave:** 1

### Task 2: Add rate-limit classification + backoff helper module
- **Files:** `src/server/rateLimit.ts`, `src/server/rateLimit.test.ts`
- **Verification:** `isRateLimitStatus(429) === true`, `isRateLimitStatus(500) === false`;
  `RateLimitTracker` classifies the 3rd consecutive failure for a provider as rate-limited
  and resets on success (REQ-pcrl-006's scenario); `withBackoff` retries a thunk on a
  rate-limited failure up to a bounded count with exponential delay, and propagates the
  final failure once exhausted (REQ-pcrl-007's two scenarios, provider-agnostic unit here —
  ingestion-specific wiring is Task 10).
- **Depends on:** none
- **Wave:** 1

### Task 3: Wire Finnhub to explicit 429 detection
- **Files:** `src/server/providers/finnhub.ts`, `src/server/providers/finnhub.test.ts`
- **Verification:** `fetchCompanyNews` still returns `null` on any failure (contract
  unchanged) but a 429 response is logged/classified via `isRateLimitStatus`, distinct from
  other failures — REQ-pcrl-005's scenario.
- **Depends on:** Task 1, Task 2
- **Wave:** 2

### Task 4: Wire Yahoo Finance functions to the heuristic tracker
- **Files:** `src/server/providers/yahooFinance.ts`, `src/server/providers/yahooFinance.test.ts`
- **Verification:** `fetchLatestPrice`, `fetchPriceHistory`, `searchSymbols`,
  `fetchOverview`, `fetchDividends` each record success/failure against the shared
  `yahooFinance` tracker key; 3 consecutive failures across different tickers/functions
  classify as a possible rate limit (REQ-pcrl-006's scenario, using `fetchLatestPrice` as
  the concrete case per the proposal).
- **Depends on:** Task 2
- **Wave:** 2

### Task 5: Wire SEC EDGAR to the heuristic tracker
- **Files:** `src/server/providers/secEdgar.ts`, `src/server/providers/secEdgar.test.ts`
- **Verification:** SEC EDGAR fetch failures record against a `secEdgar` tracker key with
  the same consecutive-failure classification as Task 4, proving the module is genuinely
  shared (not Yahoo-specific).
- **Depends on:** Task 2
- **Wave:** 2

### Task 6: Cache-aside wiring for the price route
- **Files:** `src/routes/api/price/$ticker.ts`, `src/routes/api/price/$ticker.test.ts`
- **Verification:** REQ-pcrl-001's three scenarios — fresh cache served without a provider
  call, stale cache triggers refetch + store update, provider failure falls back to stale
  cache. `payloadType: 'price'`, `ttlMs: 2 * 60 * 1000`.
- **Depends on:** none
- **Wave:** 1

### Task 7: Cache-aside wiring for the history route, period-qualified
- **Files:** `src/routes/api/history/$ticker.ts`, `src/routes/api/history/$ticker.test.ts`
- **Verification:** REQ-pcrl-002's two scenarios — a `1M` cache entry doesn't answer a `1Y`
  request (distinct `payloadType: \`history:${period}\``), fresh cache served without a
  provider call. `ttlMs: 60 * 60 * 1000`.
- **Depends on:** none
- **Wave:** 1

### Task 8: Cache-aside wiring for the overview route
- **Files:** `src/routes/api/overview/$symbol.ts`, `src/routes/api/overview/$symbol.test.ts`
- **Verification:** REQ-pcrl-003's scenario — fresh cache served without a provider call.
  `payloadType: 'overview'`, `ttlMs: 15 * 60 * 1000`.
- **Depends on:** none
- **Wave:** 1

### Task 9: Cache-aside wiring for the dividends route
- **Files:** `src/routes/api/dividends/$symbol.ts`, `src/routes/api/dividends/$symbol.test.ts`
- **Verification:** REQ-pcrl-004's scenario — fresh cache served without a provider call,
  including the empty-list-is-valid case. `payloadType: 'dividends'`,
  `ttlMs: 24 * 60 * 60 * 1000`.
- **Depends on:** none
- **Wave:** 1

### Task 10: Wire backoff/retry into the Yahoo price ingestion batch job
- **Files:** `src/server/ingestion.ts`, `src/server/ingestion.test.ts`
- **Verification:** REQ-pcrl-007's two scenarios — a rate-limited ticker that succeeds on
  retry is written and counted in `written`; a ticker that exhausts retries is counted in
  `skipped` (unchanged failure contract). Live routes (Tasks 6-9) are unaffected by this
  task — no retry added there.
- **Depends on:** Task 2, Task 4
- **Wave:** 3

### Task 11: Distinguish failure from empty in `fetchDividends`, wire the route to it
- **Files:** `src/server/providers/yahooFinance.ts`, `src/server/providers/yahooFinance.test.ts`,
  `src/routes/api/dividends/$symbol.ts`, `src/routes/api/dividends/$symbol.test.ts`
- **Verification:** The MODIFIED requirement's two scenarios (`fetchDividends` returns
  `null` on failure, `[]` on genuine emptiness) plus REQ-pcrl-004's two new scenarios
  (failure falls back to stale instead of overwriting with empty; a genuinely dividend-free
  symbol still caches as an empty `200`). Update `dividends/$symbol.ts`'s `cachedFetch` call
  to pass an `onMiss` that returns an empty `200` (mirroring `news.ts`'s pattern) so the
  "never 404, always 200" contract holds when there's no cache and the fetch fails.
- **Depends on:** none (touches the same file as Task 4 — same worker batch, sequenced
  after Task 4 to avoid the two edits conflicting mid-batch)
- **Wave:** 2 (runs in Batch B, after Task 4 lands)
