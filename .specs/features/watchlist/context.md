# Watchlist Context

**Gathered:** 2026-08-10
**Spec:** `.specs/features/watchlist/spec.md`
**Status:** Ready for design

---

## Feature Boundary

A persisted, globally-shared set of tracked tickers with a sidebar to add / remove / select
them, where selecting a ticker drives the entire dashboard. The watchlist is also the symbol
source for scheduled ingestion (env var as fallback). No auth, no per-user lists, no symbol
validation on add, no reordering — see spec.md Out of Scope.

---

## Implementation Decisions

### D1 — Ownership scope: one global shared watchlist

- The app has no user/auth/session concept; a single shared `watchlist` table serves the whole
  friends group. Everyone sees and edits the same list.
- Rejected: per-user watchlists — would require inventing user identity, out of scope for #45.

### D2 — Ingestion coupling: watchlist drives it, env is the fallback

- Scheduled ingestion pulls its symbol set from the watchlist table.
- When the watchlist is empty, it falls back to `settings.trackedTickers` (env `TRACKED_TICKERS`).
- No user-visible effect today (`INGEST_ENABLED=false` by default), but it's the architecture the
  ticket asks for and is cheap to wire now.

### D3 — Selection: membership persisted, active ticker is client state

- The DB persists *membership* only. The currently-selected ticker is client-side session state.
- Default active ticker = first watchlist symbol; `AAPL` when the watchlist is empty (preserving
  today's `DEFAULT_TICKER` behavior).
- Rejected: a "selected" column / localStorage persistence of the active ticker — unneeded for MVP.

### D4 — Adding: accept any normalized symbol, no provider validation

- On add, `normalizeTicker` (trim + uppercase); reject only empty/whitespace or > 32 chars.
- No call to a provider to check the symbol is real — consistent with the rest of the app, which
  treats an unknown symbol as a normal empty result, never an error.
- Dedupe is case-insensitive by virtue of normalization; soft-cap the list at 50 entries.

### Agent's Discretion

- Exact sidebar layout/styling (reuse `Panel` + shadcn/ui primitives; match existing panels).
- Whether the add control is an inline input+button or reuses the existing `TickerSearch`
  component — pick during design to avoid duplicating search UI.
- Placement of the sidebar within the responsive layout (left column on wide screens, collapses
  on narrow) — design against the existing `columns` layout in `-Home.tsx`.
- Ordering detail confirmed as insertion order oldest-first; mutation endpoints return the full
  updated list; these are logged as assumptions in the spec.

### Declined / Undiscussed Gray Areas → Assumptions

All four presented gray areas were discussed and resolved (D1–D4). Remaining lower-level choices
(ordering, mutation response shape, soft-cap value, normalization, add-race safety) are logged in
the spec's Assumptions & Open Questions with chosen defaults + rationale.

---

## Specific References

No specific product references named. Reuse the established patterns: `Panel.tsx` wrapper,
`use<Feature>` hook + `api.ts` per feature, `withApiErrors` + zod schemas server-side, Drizzle
table in `db.ts` + a generated migration in `drizzle/`.

---

## Deferred Ideas

- Reordering / drag-to-sort the watchlist.
- Per-user watchlists (needs an auth feature first).
- Richer entries (notes, target price, tags) — relates to price-targets #41.
- Selecting from the watchlist to drive the compare-tickers overlay (#46) — natural follow-up.
