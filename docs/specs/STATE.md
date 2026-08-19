# Project State

## Decisions

### AD-001: Rate-limit detection precision matches what each provider actually documents
**Date:** 2026-07-26
**Decision:** Finnhub gets explicit HTTP 429 detection. Yahoo Finance (unofficial API, no
documented status codes) and SEC EDGAR (no hard limit, fair-use policy) get heuristic
consecutive-failure detection instead of a fabricated formal signal.
**Rationale:** Inventing false precision (e.g. treating an undocumented Yahoo error as a
definite rate-limit) is worse than an honest heuristic — future provider modules should
follow this same "match detection to the documented signal" rule rather than assuming every
provider looks like Finnhub.

### AD-002: Backoff/retry lives at the batch-ingestion layer, not on live routes
**Date:** 2026-07-26
**Decision:** Live, user-facing API routes never retry inline on a rate-limit or fetch
failure — they fail straight through to the existing stale-cache-or-empty fallback.
Retry-with-backoff only runs inside background/batch jobs (e.g. `ingestion.ts`), where
added latency has no user waiting on it.
**Rationale:** A user-facing request shouldn't pay multi-attempt backoff latency for a
freshness gain it didn't ask for. This is a durable rule for any future live route or batch
job in this project, not just this change.

### AD-003: A provider with no batch/background caller gets rate-limit detection but not retry
**Date:** 2026-07-26
**Decision:** When a provider (e.g. Finnhub, SEC EDGAR today) is only ever called from live
routes, ship rate-limit classification/logging for it now, but don't build a retry path
that has nowhere to run (per AD-002, live routes don't retry). Adding a batch/ingestion job
for that provider is separate, future scope.
**Rationale:** Avoids building an unused retry path and avoids silently expanding a
ticket's scope into "add new cron jobs" when the acceptance criteria didn't ask for that.

### AD-004: One writer per `payloadType`, and its shape is the route's response schema
**Date:** 2026-08-19
**Decision:** Where several callers write the same `(symbol, payloadType)` row, they all go
through one helper that validates against the schema the *read* path rehydrates with (see
`src/server/priceCache.ts` for `price`, written by the route, the snapshot endpoint and the
ingestion job). A route that caches through `cachedFetch` owns the shape of its
`payloadType`; nothing may write that key in another shape.
**Rationale:** `cachedFetch` rehydrates cached JSON through the route's response schema, so
a row written in any other shape fails `safeParse` and is silently unusable — it serves
neither a fresh hit nor the stale-cache fallback. The failure is invisible: no error, no
log, just a cache that never hits and a stale-fallback that 404s instead. Per-module tests
cannot catch it because each module is internally consistent; the guard is a test that has
one writer's output read back by the other's read path.

### AD-005: Heuristic detection keys streaks per operation *and* per provider
**Date:** 2026-08-19
**Decision:** `createProviderRateLimit` tracks a consecutive-failure streak per
`${provider}:${op}` and a second one per `${provider}`, warning when either crosses the
threshold. Supersedes the original provider-key-only scheme.
**Rationale:** Neither streak subsumes the other. A provider-wide streak alone is masked by
the provider's busiest caller — Yahoo's `search` op backs autocomplete and is deliberately
uncached, so one successful keystroke between price failures reset the streak and the
detector effectively never fired. A per-op streak alone never trips for a throttle spread
thinly across endpoints, which is the normal shape for SEC EDGAR's `tickers` →
`submissions` → document walk.

### AD-006: Detection feeds backoff; a permanently-failing key stops consuming retries
**Date:** 2026-08-19
**Decision:** Amends AD-003. Detection state is readable (`isYahooLikelyRateLimited`), and
`ingestYfinancePrices` uses it to widen its retry spacing while the provider looks
throttled. Separately, a ticker that fails every attempt of `RATE_LIMIT_STREAK_THRESHOLD`
consecutive batches stops spending its retry budget until one clean fetch earns it back.
AD-003's "no retry path for a provider with no batch caller" still stands.
**Rationale:** AD-003 originally justified not gating ingestion's retry on the tracker by
noting that `fetchLatestPrice`'s `number | null` return has no channel for the streak
state. That is true of the return value but not of the tracker, which is module state and
can simply be read. Without the read, every classification in the change ended at a log
line that nothing consumed. The dead-ticker rule addresses the mirror problem: a delisted
or mistyped `TRACKED_TICKERS` entry returns `null` exactly like a throttled call, so it
burned a full retry budget on every tick forever — multiplying provider load in a change
whose purpose is reducing it.

## Handoff
**In-flight change:** provider-caching-rate-limits
**Phase:** Tasks
**Last action:** Design complete (docs/specs/changes/provider-caching-rate-limits/design.md)
**Next action:** Write tasks.md with wave assignments, then offer sub-agent delegation
(worktree.md) before Execute.
