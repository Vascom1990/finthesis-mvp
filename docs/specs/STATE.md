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

## Handoff
**In-flight change:** provider-caching-rate-limits
**Phase:** Tasks
**Last action:** Design complete (docs/specs/changes/provider-caching-rate-limits/design.md)
**Next action:** Write tasks.md with wave assignments, then offer sub-agent delegation
(worktree.md) before Execute.
