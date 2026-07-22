# Company News Context

**Gathered:** 2026-07-22
**Spec:** `.specs/features/company-news/spec.md`
**Status:** Ready for design

---

## Feature Boundary

A recent, ticker-tagged company-news panel: a backend endpoint `GET /api/news/{symbol}` that
returns normalized items (headline, source, url, datetime), and a frontend panel that lists them
with source and relative time. Finnhub-only, cached, best-effort. No fallback provider, no
ingestion job, no sentiment/ranking (see Out of Scope).

**Packaging (AD-007):** #38 delivers **P1** (the default cached feed) only. The **P2** browsing
controls below are fully designed and folded into the spec, but ship as a **separate follow-up
ticket** on top of P1.

---

## Implementation Decisions

### Providers (AD-001)
- Finnhub `company-news` is the only provider this ticket.
- Marketaux fallback deferred to a fast-follow ticket (verified free but 100 req/day — a weak backup).

### Caching / freshness (AD-002)
- Cache-aside in the normalized store, `payload_type="news"`, 30-minute TTL.
- On provider failure/absence, serve a stale cache if one exists.

### Ingestion (AD-003)
- Endpoint-only; no scheduled job in this ticket.

### Bounds & selection (AD-004)
- Ticker-tagged articles from the last 30 days, sorted newest-first, capped at 20.
- Selection is purely chronological — no relevance/sentiment scoring.

### Empty & error behaviour (AD-005, AD-006)
- Quiet/unknown/non-US symbol → `200 {news: []}` (news providers are global, not US-gated).
- Provider best-effort: missing key or transport/parse failure logs and returns empty; never 500.

### Agent's Discretion
- Exact relative-time bucket thresholds and wording (defaulted in spec Assumptions).
- Internal module/function names and the shared vs. news-specific cache-aside helper shape,
  as long as they follow the existing `providers/` + `store` + `main` conventions.
- Panel visual layout within the existing `Panel`/shadcn design system.

### Declined / Undiscussed Gray Areas → Assumptions
- All gray areas were discussed and resolved; secondary defaults (datetime format, relative-time
  buckets, malformed-item skipping, url de-duplication) are logged in the spec's Assumptions table.

---

## Specific References

No specific product references given. Follow the existing stacked-panel pattern (Dividends /
Filings) for layout, states, and error handling.

---

## P2 Browsing Design (folded into spec as P2 — follow-up ticket, AD-008)

Captured here so the brainstorm isn't lost; **not built in #38**:
- **Date range picker:** from–to; selectable dates clamped to `[today − 1yr, today]` (Finnhub free
  history limit) — earlier and future dates disabled. Range because Finnhub *always* requires
  `from`+`to`; there is no single-date mode.
- **Count:** free positive-integer input, **soft-capped** (default 200); over-cap clamps, <1 rejected.
  It's a display cap on the newest end, not a guarantee to fill.
- **Custom queries are uncached** (fetched live); the 30-min cache serves only the default feed.
- **Pagination is client-side** over the already-fetched set (zero extra provider calls), with an
  items-per-page selector: 5 / 10 / 15 / 20 (default 10).

## Surfaced Issues (pre-existing, out of scope)

- **Flaky `Dividends.test.tsx > renders the mini bar chart`** — passes in isolation but times
  out finding the chart's `role="img"` under full-suite concurrency (lazy Recharts + Suspense +
  `waitFor`). Confirmed present on the develop baseline (with the news files removed), so it's
  **not** introduced by #38. Frontend gates for #38 tasks therefore require: new tests pass AND
  the only failure is this known flake. Worth a separate fix ticket (raise the `waitFor` timeout
  or stabilize the lazy-chart mount in tests).

## Deferred Ideas

- **Marketaux fallback provider** — resilience when Finnhub is down/unconfigured (fast-follow).
- **Scheduled news ingestion job** — pre-warm the cache for tracked tickers ("one job per source").
- **News sentiment / relevance ranking** — could reuse the filings sentiment machinery later.
