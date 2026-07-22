# Project State

Project memory for spec-driven work. Decisions are durable; Handoff is the in-flight snapshot.

## Decisions (AD-NNN)

### AD-001 — News providers: Finnhub only this ticket
Company news (#38) uses **Finnhub `company-news` only**. The Marketaux fallback named in the
ticket is deferred to a small fast-follow. **Why:** Finnhub's free tier is generous (60
calls/min, company news included) and the 30-min cache (AD-002) already covers short provider
outages, so a second provider adds little for the MVP while doubling code + tests. Marketaux's
free tier is capped at 100 requests/day — a weak backup.

### AD-002 — News caching: cache-aside, 30-min TTL, stale-on-failure
News is cached in the normalized store (`payload_type="news"`), 30-minute TTL, mirroring the
statements/filings cache-aside flow. On provider failure/absence, serve a stale cache if present.
**Why:** balances freshness against the free-tier rate limit; gives a graceful degrade path.

### AD-003 — News ingestion: endpoint-only
No scheduled ingestion job in #38 — on-demand cache-aside endpoint only. **Why:** background jobs
are off by default (`INGEST_ENABLED=false`), so a job has no user-visible effect today; it's
cleanly a later ticket.

### AD-004 — News bounds: 20 items, last 30 days, newest-first
Fetch ticker-tagged articles from the last 30 days, sort newest-first, cap at 20. **Why:** the
API imposes no small per-request cap, so this is a display choice; 30-day window keeps
lightly-covered symbols from looking empty, the cap of 20 bounds noisy large-caps.

### AD-005 — Empty / non-US / unknown symbol → 200 with `news: []`
News providers are global (not CIK/US-gated like EDGAR). No articles — whether a quiet symbol,
an unknown one, or an unsupported market — is a normal empty state: return `200 {news: []}`, not
404, mirroring the dividends endpoint. **Why:** empty is indistinguishable from unknown upstream;
a friendly empty panel beats a misleading error.

### AD-006 — Provider is best-effort; keyless dev degrades to empty
The Finnhub client follows the `providers/` contract: transport/parse failures and a missing
`FINNHUB_API_KEY` log and return an empty result rather than raising. Without a key (dev/tests),
the endpoint returns `200 {news: []}`. Tests mock the provider — no network/key needed.

### AD-007 — Split packaging: P1 in #38, browsing (P2) in a follow-up
#38 ships **P1 only** — the default cached feed. The custom date-range/count/pagination browsing
(**P2**) is fully designed and folded into the spec but ships as a **separate follow-up ticket**.
**Why:** P2 is ~2–3× the core in UI + plumbing; P1 delivers standalone value and P2 builds on it
with no rework, keeping each PR reviewable.

### AD-008 — P2 browsing shape (design captured, not built in #38)
Range picker (from–to; Finnhub always needs both) clamped to `[today − 1yr, today]`; free-input
count soft-capped at 200; **custom queries uncached** (cache serves only the default feed);
**client-side pagination** over the fetched set with items-per-page presets 5/10/15/20 (default 10).
**Why:** Finnhub can't paginate (single-shot date-range response) and only serves ~1yr of history,
so pagination is client-side and the calendar is clamped; live custom queries avoid multiplying
cache-key cardinality.

---

## Handoff

**Feature:** company-news (#38) — P1 default cached news feed (P2 browsing = follow-up ticket).
**Branch:** `feature/38-company-news` (off `develop`).
**Phase:** DONE — P1 complete, Verifier PASS (validation.md). Pushed; PR #78 → develop (reviewer Khinse6). P2 follow-up filed as issue #79.
**Gates:** backend `pytest` 87 passed; frontend lint+typecheck clean, `npm test` 150 passed / 1 failed (pre-existing Dividends lazy-chart flake, documented in context.md — not from #38).
**Next step:** Await PR #78 review/merge. Optional: separate ticket for the flaky Dividends chart test. P2 browsing controls tracked in #79.
