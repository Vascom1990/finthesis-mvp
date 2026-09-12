# Company News Feed Specification

Ticket: [#38](https://github.com/Vascom1990/finthesis-mvp/issues/38) · Depends on: #29 (done)

> **Packaging (AD-007):** This ticket (#38) ships **P1 only** — the default cached news feed.
> The **P2** custom date-range / count / pagination browsing controls are fully designed below
> but ship as a **separate follow-up ticket** (to be created), built on top of P1 with no rework.

## Problem Statement

The app shows a symbol's price, overview, statements, dividends and filings but no *news* — so
a user researching a ticker has no in-app sense of what's happening around the company right
now. This feature adds a recent, ticker-tagged company-news feed as another stacked panel.

## Goals

- [ ] (P1) Backend endpoint `GET /api/news/{symbol}` returning normalized news items (headline, source, url, datetime).
- [ ] (P1) Frontend news panel listing recent items with source and a relative time ("2h ago").
- [ ] (P1) Best-effort + cached: never 500s the app; protects the provider free-tier quota.
- [ ] (P2, follow-up) Custom browsing: date-range + count query with client-side pagination.

## Out of Scope (for #38)

| Feature | Reason |
| ------- | ------ |
| P2 browsing (date-range + count + pagination) | Fully designed below; ships as a separate follow-up ticket, not #38 (AD-007). |
| Marketaux fallback provider | Deferred to a fast-follow ticket (AD-001); Finnhub-only. |
| Scheduled news ingestion job | Deferred (AD-003); background jobs are off by default today. |
| News sentiment / relevance ranking | Selection is chronological (newest-first); no scoring. Filings already own sentiment. |
| Deep archive beyond Finnhub's 1-year free-tier history | Provider limit; a different provider/design would be a separate feature. |
| Per-article images / thumbnails / summaries | Panel shows headline + source + time + link only; parity with sibling panels. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Provider | Finnhub only | AD-001 | y |
| Caching (P1 default feed) | Cache-aside, 30-min TTL, stale-on-failure | AD-002 | y |
| Ingestion | Endpoint-only | AD-003 | y |
| P1 default bounds | 20 items, last 30 days, newest-first | AD-004 | y |
| Empty/unknown symbol | `200 {news: []}` (not 404) | AD-005 | y |
| Keyless dev/tests | Provider returns empty; endpoint 200 empty; tests mock provider | AD-006 | y |
| Packaging | P1 in #38, P2 in follow-up ticket | AD-007 | y |
| P2 browsing shape | Range picker (clamped 1yr) + free count (soft-capped) + client-side pagination | AD-008 | y |
| `datetime` format | ISO 8601 UTC string (e.g. `2026-07-20T14:03:00Z`) | Consistent with other endpoints; frontend derives relative time | y (default) |
| Relative-time buckets | `just now` (<1m), `Nm ago` (<1h), `Nh ago` (<24h), `Nd ago` (<30d), else absolute date | Readable convention; no i18n for MVP | y (default) |
| Malformed provider item (missing headline/url/timestamp) | Skip that item | One bad article must not blank the panel | y (default) |
| Duplicate articles (same url) | De-duplicate by url, keep newest | Providers occasionally repeat a story | y (default) |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: See recent company news for the active symbol ⭐ MVP (this ticket, #38)

**User Story**: As someone researching a stock, I want a panel of recent headlines tagged to
that company, each with its source, age and a link, so I can gauge what's happening now without
leaving the app.

**Why P1**: This *is* the shippable feature — a complete backend→frontend vertical slice.

**Acceptance Criteria**:

1. WHEN `GET /api/news/{symbol}` is called for a symbol with recent tagged news THEN the system SHALL respond `200` with `{ symbol, news: [...] }` where each item has `headline` (non-empty string), `source` (string), `url` (string), and `datetime` (ISO 8601 UTC string).
2. WHEN the endpoint returns news THEN the items SHALL be sorted newest-first and number at most 20, drawn from the last 30 days.
3. WHEN a fresh cached payload exists (younger than 30 min) THEN the system SHALL serve it without calling the provider.
4. WHEN there is no fresh cache THEN the system SHALL fetch from the provider, cache the normalized result, and return it.
5. WHEN the provider fails or is unconfigured AND a cached payload exists THEN the system SHALL serve the stale cache.
6. WHEN the provider fails or is unconfigured AND no cache exists THEN the system SHALL respond `200` with `{ news: [] }` (never a 500).
7. WHEN a symbol has no tagged news (quiet, unknown, or non-US) THEN the system SHALL respond `200` with `{ news: [] }` (not 404).
8. WHEN the news panel has items THEN the frontend SHALL render each as headline (a link opening in a new tab with `rel="noopener noreferrer"`), its source, and a relative time derived from `datetime`.
9. WHEN the panel is loading, errored, or empty THEN the frontend SHALL render the matching state (empty = "No recent news for this symbol.").
10. WHEN the active ticker changes THEN the panel SHALL refetch and show that symbol's news.

**Independent Test**: With the provider mocked to return a fixed article set, `GET /api/news/AAPL` returns the normalized, capped, newest-first list; the panel renders headlines/sources/relative-times and links; switching ticker refetches.

---

### P2: Browse historical news by date range + count, with pagination (#79)

**User Story**: As someone researching a stock, I want to pick a date range and how many
headlines to pull, and page through the results, so I can study the news around a specific past
period — not only the latest.

**Why P2 / separate ticket**: Real value, but ~2–3× the core feed in UI + plumbing (AD-007). P1
delivers standalone value; P2 builds on it with no rework. **Not executed in #38.**

**Acceptance Criteria** (for the follow-up ticket):

1. WHEN the user opens the news filters THEN the system SHALL present a from–to date range picker whose selectable dates are clamped to `[today − 1 year, today]` (Finnhub free-tier history limit); earlier and future dates are disabled.
2. WHEN the user applies a from–to range and a count THEN the backend SHALL fetch the symbol's ticker-tagged news in `[from, to]`, sort newest-first, and return at most `count` items.
3. WHEN a custom query is applied THEN the backend SHALL bypass the cache (fetch live); the 30-min cache serves only the default feed.
4. WHEN the count is set THEN it SHALL accept a free positive integer, soft-capped at an upper bound (default 200); values above the cap clamp to the cap, values below 1 are rejected.
5. WHEN results are displayed THEN the panel SHALL paginate them **client-side** with an items-per-page selector offering 5 / 10 / 15 / 20 (default 10); page changes make no additional provider calls.
6. WHEN a custom query returns fewer items than the count THEN the panel SHALL show what exists (the count is a cap, not a guarantee).

**Independent Test**: With the provider mocked, applying a range+count returns newest-first ≤count items live (no cache write); the calendar disables out-of-window dates; pagination flips pages over the fetched set at the chosen page size.

---

## Edge Cases (P1)

- WHEN the provider returns an item missing `headline`, `url`, or a parseable timestamp THEN the system SHALL skip that item and return the rest.
- WHEN the provider returns duplicate articles (same `url`) THEN the system SHALL de-duplicate, keeping the newest.
- WHEN the provider returns more than 20 items in-window THEN the system SHALL return only the newest 20.
- WHEN an item's timestamp is <1 min / <1 h / <24 h / <30 d / older THEN the frontend SHALL render `just now` / `Nm ago` / `Nh ago` / `Nd ago` / an absolute date respectively.
- WHEN `datetime` is malformed on the frontend THEN the relative-time SHALL degrade to the raw value (or empty) rather than "NaN"/crashing.
- WHEN the provider is unreachable (timeout) THEN the client SHALL log and return empty rather than raise (best-effort provider contract).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| NEWS-01 | P1 | Design | Pending |
| NEWS-02 | P1 | Design | Pending |
| NEWS-03 | P1 | Design | Pending |
| NEWS-04 | P1 | Design | Pending |
| NEWS-05 | P1 | Design | Pending |
| NEWS-06 | P1 | Design | Pending |
| NEWS-07 | P1 | Design | Pending |
| NEWS-08 | P1 | Design | Pending |
| NEWS-09 | P1 | Design | Pending |
| NEWS-10 | P1 | Design | Pending |
| NEWS-11 | P2 | Tasks (#79) | Mapped to T8, T13, T14, T17 |
| NEWS-12 | P2 | Tasks (#79) | Mapped to T9, T10, T11, T12, T17 |
| NEWS-13 | P2 | Tasks (#79) | Mapped to T8, T10 |
| NEWS-14 | P2 | Tasks (#79) | Mapped to T8, T10, T14 |
| NEWS-15 | P2 | Tasks (#79) | Mapped to T15, T16, T17 |
| NEWS-16 | P2 | Tasks (#79) | Mapped to T15, T17 |

**ID → AC mapping:** NEWS-01…10 = P1 acceptance criteria 1…10; NEWS-11…16 = P2 acceptance criteria 1…6.

**Coverage (#38 / P1):** 10 P1 requirements, all shipped and Verifier-PASSed.

**Coverage (#79 / P2):** 6 P2 requirements (NEWS-11…16), all 6 mapped to tasks T8–T17 in
`tasks.md`, 0 unmapped.

---

## Success Criteria (#38 / P1)

- [ ] `GET /api/news/AAPL` returns normalized, newest-first, ≤20 items; unknown/quiet symbol returns `200 {news: []}`.
- [ ] Provider failure never produces a 500 (stale cache or empty).
- [ ] News panel renders headline/source/relative-time/link and its loading/error/empty states, refetching on ticker change.
- [ ] `pytest` and the Vitest suite green; lint + typecheck clean; `.env.example` unchanged (key already present from #29).
