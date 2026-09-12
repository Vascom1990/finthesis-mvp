# Validation: provider-caching-rate-limits

## Verdict: PASS

## Task completion
- Task 1 (status-preserving fetch variants): committed (6454be5) + test present (`src/server/httpClient.test.ts`, `fetchWithStatus`/`fetchJsonWithStatus` suites)
- Task 2 (rate-limit classification + backoff helper): committed (9d25b58) + test present (`src/server/rateLimit.test.ts`)
- Task 3 (Finnhub 429 wiring): committed (08fc92c) + test present (`src/server/providers/finnhub.test.ts`, "rate-limit classification (REQ-pcrl-005)")
- Task 4 (Yahoo heuristic tracker wiring): committed (49e7c41) + test present (`src/server/providers/yahooFinance.test.ts`, "Yahoo Finance rate-limit heuristic (REQ-pcrl-006)")
- Task 5 (SEC EDGAR heuristic tracker wiring): committed (3000511) + test present (`src/server/providers/secEdgar.test.ts`, "SEC EDGAR rate-limit heuristic (REQ-pcrl-006, shared module proof)")
- Task 6 (price route cache-aside): committed (666ca14) + test present (`src/routes/api/price/$ticker.test.ts`)
- Task 7 (history route cache-aside, period-qualified): committed (7a7267c, formatting fixup ddc996e) + test present (`src/routes/api/history/$ticker.test.ts`)
- Task 8 (overview route cache-aside): committed (09eb79a) + test present (`src/routes/api/overview/$symbol.test.ts`)
- Task 9 (dividends route cache-aside): committed (8bfbc16) + test present (`src/routes/api/dividends/$symbol.test.ts`)
- Task 10 (backoff/retry in ingestion batch): committed (eaff87f) + test present (`src/server/ingestion.test.ts`, REQ-pcrl-007 cases)
- Task 11 (fetchDividends failure/emptiness split): committed (9144b7b) + test present (`src/server/providers/yahooFinance.test.ts` fetchDividends suite, `src/routes/api/dividends/$symbol.test.ts` stale-fallback/empty-cache cases)

All 11 tasks have a corresponding atomic commit and a named test that is part of the current run. No missing or partial tasks.

## Spec-anchored outcome check

### REQ-pcrl-001 (price cache-aside)
- "fresh cache is served without a provider call": `price/$ticker.test.ts` — asserts 200 with cached body and `fetchLatestPrice` not called. Match.
- "stale cache triggers a refetch": same file — asserts new price returned and `writePayload` called with the new value. Match.
- "provider failure falls back to stale cache": same file — asserts stale price returned, not a 404. Match.

### REQ-pcrl-002 (history cache-aside, period-qualified)
- "one period's cache doesn't leak into another's": `history/$ticker.test.ts` — asserts provider called for `1Y`, `readPayload` invoked with `history:1Y` and never `history`. Match.
- "fresh cache served without provider call": same file. Match.

### REQ-pcrl-003 (overview cache-aside)
- "fresh cache served without provider call": `overview/$symbol.test.ts`. Match.

### REQ-pcrl-004 (dividends cache-aside, amended)
- "fresh cache served without provider call": `dividends/$symbol.test.ts`. Match.
- "provider failure falls back to stale instead of caching empty": same file — asserts stale non-empty list returned and `writePayload` NOT called. Match, exact.
- "genuinely dividend-free symbol still caches as empty": same file — asserts 200 `{dividends: []}` and `writePayload` called with the empty list. Match.

### REQ-pcrl-005 (Finnhub 429 detection)
- "429 logged as rate-limit, distinct from generic failure": `finnhub.test.ts` — asserts `null` returned and `console.warn` called with a rate-limit-matching string; a parallel test asserts a 500 does NOT trigger that warning. Match, and the negative case sharpens the distinction the scenario calls for.

### REQ-pcrl-006 (Yahoo/EDGAR heuristic detection)
- "burst of 3 consecutive failures flagged": `rateLimit.test.ts` unit-level (1st/2nd not flagged, 3rd flagged, reset-on-success, per-provider independence) plus `yahooFinance.test.ts`'s integration-level case using `fetchLatestPrice` exactly as the proposal's concrete example, and `secEdgar.test.ts` proving the same module is genuinely shared. Match.

### REQ-pcrl-007 (backoff + retry in ingestion)
- "rate-limited ticker retried before being skipped": `ingestion.test.ts` — first attempt `null`, second succeeds, asserts `written: 1`, `fetchLatestPrice` called twice. Match.
- "exhausting retries still skips gracefully": same file — asserts `skipped: 1`, called `1 + INGEST_PRICE_RETRY_COUNT` times, batch continues (covered by the pre-existing "one bad ticker does not stop the batch" test). Match.

### MODIFIED: fetchDividends failure vs. emptiness
- "provider failure returns null, not []": `yahooFinance.test.ts` fetchDividends suite. Match.
- "genuinely dividend-free symbol returns []": same file. Match.

### MODIFIED: httpClient status preservation
- "429 distinguishable from 500": `httpClient.test.ts` `fetchWithStatus`/`fetchJsonWithStatus` suites, explicit 429-vs-500 cases. Match.
- "existing callers unaffected": same file — `fetchWithTimeout`/`fetchJson` suites unchanged, still collapse non-2xx to `null`. Match.

No untraceable scenarios; no precision gaps found — every scenario's Then-clause is matched by a specific assertion, not a vague "something happened" check.

## Discrimination sensor
- `rateLimit.ts`: `streak >= RATE_LIMIT_STREAK_THRESHOLD` → `streak > RATE_LIMIT_STREAK_THRESHOLD` (off-by-one on the 3-streak threshold) — killed (2 failures in `rateLimit.test.ts`).
- `cacheAside.ts`: `if (data === null)` → `if (data !== null)` (invert the fetch-failure branch) — killed decisively (large batch of failures across `cacheAside.test.ts` and all four cached routes' tests).
- `history/$ticker.ts`: `` `history:${period}` `` → `'history'` (drop period-qualification) — killed (`history/$ticker.test.ts`'s REQ-pcrl-002 leak test).
- `rateLimit.ts`: `withBackoff`'s `attempt >= opts.retries` → `attempt > opts.retries` (off-by-one, one extra retry) — killed (multiple test failures/hangs in `rateLimit.test.ts` and `ingestion.test.ts` under fake timers).
- `finnhub.ts`: `isRateLimitStatus(status)` → `isRateLimitStatus(500)` (always classify as non-rate-limit) — killed (`finnhub.test.ts`'s REQ-pcrl-005 429 case).

All 5 mutations were killed by the existing suite; no surviving mutants. Every mutation was reverted immediately after observing the failing run; `git status`/`git diff` confirm the working tree is clean (only the pre-existing untracked `docs/specs/` directory, unrelated to source).

## Full-regression check
- `pnpm typecheck`: clean.
- `pnpm exec oxlint`: clean (no output).
- `pnpm test -- --run`: 53 test files, 360 tests passed (baseline at cfa4bb6 was 321 tests passing, confirmed by a fresh `git worktree` checkout of cfa4bb6 run through the same suite — net +39 tests, all new, all green). Two stderr lines ("module is not defined" from `react/index.js`, "require is not defined" from `pg/lib/index.js`) print during the run but do not fail any test; reproduced identically against the cfa4bb6 baseline, so this is pre-existing harness noise unrelated to this change, not a regression.

No regressions caused by this change.

## Constitution check
No `docs/specs/constitution.md` exists — skipped per instructions.

## Deviation note: Task 10's `withBackoff` retry predicate
Design.md's dataflow section states the ingestion retry loop should trigger "attempt fails + RateLimitTracker says 'rate-limited'", implying a gate on `RateLimitTracker`'s 3-consecutive-failure streak. The shipped code instead uses `(result) => result === null` — it retries on **any** failure, not one gated by the streak.

Evaluated as an acceptable, effectively necessary deviation, not a fail, for two reasons:
1. **The scenario text requires it.** REQ-pcrl-007's first scenario is explicit: `fetchLatestPrice` for `MSFT` "is rate-limited on the first attempt" and the retry on the second attempt succeeds. A streak-gated predicate (threshold 3) would not classify an isolated first failure as rate-limited, so that retry would never fire — the shipped predicate is what makes the literal scenario text true, not a shortcut around it.
2. **The gate is not mechanically available at this call site.** `fetchLatestPrice`'s return type is `number | null` — the only contract `withBackoff`'s predicate can observe. `RateLimitTracker`'s streak state lives inside `yahooFinance.ts`, entirely encapsulated (not exported, not threaded through the return value). Gating on it would require a new return shape or an exported streak-check, which neither design.md nor tasks.md specifies concretely — design.md's wording here is aspirational shorthand for "a rate-limit-related failure," not a precise call-site contract.

This is a spec/design under-specification (design.md's dataflow narrative outruns what the chosen interfaces can actually express) rather than an implementer shortcut — the code comment in `ingestion.ts` states the reasoning inline. Recorded as a `spec_precision_gap` lesson candidate: future design docs for this kind of cross-module signal should specify the concrete data shape the gate reads, not just the intent.

## Diff range
cfa4bb6..HEAD (12 commits: 6454be5, 9d25b58, 666ca14, 7a7267c, 09eb79a, 8bfbc16, ddc996e, 08fc92c, 49e7c41, 9144b7b, 3000511, eaff87f)
