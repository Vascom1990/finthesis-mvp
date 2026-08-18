# Watchlist Specification

_GitHub issue #45 — full-stack ticket (backend + frontend together). Part of the
`financial-data-api-plan.md` backlog — **Solution 1 (Zero-Cost Mash)**._

## Problem Statement

The dashboard views one ticker at a time, reached only by typing into search each visit —
nothing is remembered between sessions. A persisted watchlist lets the friends group keep a
set of tracked tickers and jump between them from a sidebar, turning the app from a one-shot
lookup tool into something you return to. The tracked set also becomes the symbol source for
the scheduled ingestion jobs (which currently read a hard-coded env var).

## Goals

- [ ] A watchlist of tickers that **persists in the database** across sessions/reloads.
- [ ] A **sidebar** to add, remove, and select tickers; selecting one drives the whole dashboard.
- [ ] The watchlist is the **symbol source for scheduled ingestion** (env var becomes the fallback).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Per-user / private watchlists, auth, sessions | App has no user/auth concept; one global shared list matches the friends-only MVP (context.md D1). A whole separate feature. |
| Validating a symbol is a real/tradeable ticker on add | App already treats symbols as free-text (unknown → empty panels, never an error); a provider call per add adds latency + a failure mode for no MVP value (context.md D4). |
| Persisting the *active selection* across reloads | Membership persists; the selected ticker is client-side session state (context.md D3). |
| Reordering / drag-to-sort the watchlist | Insertion order is enough for the MVP; reordering is a nice-to-have follow-up. |
| Notes, tags, target prices, or grouping on watchlist entries | A watchlist entry is just a symbol; richer entries are separate features. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Ownership scope | One **global shared** watchlist (no user concept) | Matches current no-auth architecture and friends-only audience | y (D1) |
| Ingestion coupling | Ingestion reads the watchlist table; **falls back to env `TRACKED_TICKERS` only when the watchlist is empty** | Meets the ticket's "drives ingestion" criterion with a safe default | y (D2) |
| Active selection | Membership in DB; **active ticker is client-side state**, defaults to first watchlist item, else `AAPL` | Simple, survives MVP; no "selected" column | y (D3) |
| Add validation | Accept any **non-empty, normalized** symbol; dedupe; soft-cap | Consistent with free-text symbol handling elsewhere | y (D4) |
| Ordering | **Insertion order, oldest-first** (`created_at` asc) | Stable, predictable; new adds append at the end | y (logged) |
| Mutation response shape | `POST` and `DELETE` return **`200 { symbols: string[] }`** (the full updated list) | Fits the app's hand-rolled fetch hooks — the UI re-renders from the response, no refetch | y (logged) |
| Soft-cap size | **50** entries | Generous for a friends MVP; bounds unbounded growth | y (logged) |
| Symbol normalization | `normalizeTicker` (trim + UPPERCASE) applied on add and delete | Same normalization every other endpoint uses; makes dedupe case-insensitive | y (logged) |
| Add-race safety | Unique constraint on `symbol` + `onConflictDoNothing` | DB resolves concurrent duplicate adds atomically, mirroring `store.ts` | y (logged) |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Persisted watchlist with a sidebar that drives the dashboard ⭐ MVP

**User Story**: As a member of the friends group, I want to keep a saved list of tickers in a
sidebar and click one to load it, so I can track and switch between my stocks without retyping.

**Why P1**: This is the whole user-facing value — persistence + the sidebar + selection driving
the view. It's a complete vertical slice (DB → API → UI).

**Acceptance Criteria**:

1. WHEN `GET /api/watchlist` is called THEN the system SHALL return `200 { symbols: string[] }`
   with the persisted symbols in insertion order (oldest-first); an empty watchlist SHALL
   return `200 { symbols: [] }`.
2. WHEN `POST /api/watchlist` is called with `{ symbol }` for a symbol not already present THEN
   the system SHALL normalize it (trim + uppercase), persist it, and return `200` with the full
   updated `symbols` list containing it.
3. WHEN `POST /api/watchlist` is called with a symbol already present (after normalization) THEN
   the system SHALL make no change (no duplicate row) and return `200` with the unchanged list.
4. WHEN `POST /api/watchlist` is called with a symbol that is empty/whitespace after
   normalization, or longer than 32 characters THEN the system SHALL reject it with `422` and not
   persist anything. A symbol of exactly 32 characters SHALL be accepted (the limit is
   *longer than* 32, matching the column width). A missing or non-string `symbol` field SHALL
   likewise be rejected with `422`.
5. WHEN `POST /api/watchlist` is called with a new symbol while the watchlist already holds 50
   entries THEN the system SHALL reject it with `422` and not persist it. The cap rejects
   *growth* only: re-adding an already-tracked symbol at capacity SHALL still return `200`.
6. WHEN `DELETE /api/watchlist/{symbol}` is called THEN the system SHALL remove that (normalized)
   symbol if present and return `200` with the updated `symbols` list; removing an absent symbol
   SHALL be a no-op returning `200` with the unchanged list.
7. WHEN the sidebar renders THEN it SHALL list the watchlist symbols, and WHEN the watchlist is
   empty THEN it SHALL show an empty-state message instead of an empty list.
8. WHEN the user adds a symbol via the sidebar's add control THEN that symbol SHALL appear in the
   sidebar list.
9. WHEN the user removes a symbol via the sidebar THEN that symbol SHALL disappear from the list.
10. WHEN the user selects a symbol in the sidebar THEN the dashboard's panels (overview, price
    history, statements, dividends, filings, news) SHALL load data for that symbol.
11. WHEN the app first renders THEN the active ticker SHALL default to the first watchlist symbol,
    or to `AAPL` when the watchlist is empty.
12. WHEN a symbol is loaded via the ticker search THEN a toggle control beside the search SHALL
    add it to the watchlist without it being retyped, and SHALL remove it when it is already
    tracked; the control SHALL reflect the tracked state, comparing the symbol normalized
    (trim + uppercase) against the stored list.

**Independent Test**: With a fresh DB, add `MSFT` and `AAPL` via the sidebar, reload the page →
both persist and appear; click `MSFT` → all panels show MSFT; remove `AAPL` → it disappears and
stays gone after reload.

---

### P2: Watchlist drives scheduled ingestion — SPLIT TO A FOLLOW-UP PR

> **Packaging (confirmed 2026-08-10):** P2 ships as a **separate follow-up ticket/PR**, not in
> #45. This spec keeps its design so the follow-up builds on it with no rework, mirroring the
> company-news #38 → #79 split (STATE.md AD-007). #45 delivers **P1 only**. Keeping ingestion
> changes out of this PR also avoids brushing against the in-flight provider work in PR #87.

**User Story**: As the operator, I want the ingestion jobs to pull the watchlist's symbols so the
tracked set is managed from the app, not a redeploy of an env var.

**Why P2**: Correct architecture the ticket calls for, but with `INGEST_ENABLED=false` by default
it has no user-visible effect today, so it's not part of the demoable MVP slice.

**Acceptance Criteria**:

1. WHEN a scheduled ingestion run starts and the watchlist is non-empty THEN it SHALL ingest the
   watchlist's symbols.
2. WHEN a scheduled ingestion run starts and the watchlist is empty THEN it SHALL fall back to the
   env `TRACKED_TICKERS` list.

**Independent Test**: With `INGEST_ENABLED=true` and two symbols in the watchlist, invoke the
ingestion entrypoint against a test DB and assert it read exactly those two symbols; empty the
watchlist and assert it read the env list.

---

## Edge Cases

- WHEN a symbol is added in mixed case or with surrounding whitespace (e.g. ` aapl `) THEN it
  SHALL be stored once as `AAPL` and dedupe against an existing `AAPL`.
- WHEN `DELETE` targets a symbol not in the list THEN the system SHALL return `200` (no error).
- WHEN two identical adds arrive concurrently THEN exactly one row SHALL exist afterward (unique
  constraint + `onConflictDoNothing`).
- WHEN the watchlist is empty THEN the sidebar SHALL show its empty state and the dashboard SHALL
  fall back to `AAPL`.
- WHEN the watchlist API is unreachable from the client THEN the sidebar SHALL surface an error
  state rather than crashing the dashboard (mirrors the existing feature hooks' error handling).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| WATCH-01 | P1 (AC1) GET list, insertion order, empty→[] | Executed | Verified |
| WATCH-02 | P1 (AC2) POST adds normalized symbol, returns list | Executed | Verified |
| WATCH-03 | P1 (AC3) POST idempotent dedupe | Executed | Verified |
| WATCH-04 | P1 (AC4) POST rejects empty / >32 chars → 422 | Executed | Verified |
| WATCH-05 | P1 (AC5) POST rejects at soft-cap 50 → 422 | Executed | Verified |
| WATCH-06 | P1 (AC6) DELETE removes, idempotent, returns list | Executed | Verified |
| WATCH-07 | P1 (AC7) Sidebar lists symbols + empty state | Executed | Verified |
| WATCH-08 | P1 (AC8) Add via sidebar reflects in list | Executed | Verified |
| WATCH-09 | P1 (AC9) Remove via sidebar reflects in list | Executed | Verified |
| WATCH-10 | P1 (AC10) Selecting a symbol drives all panels | Executed | Verified |
| WATCH-11 | P1 (AC11) Active ticker defaults to first item / AAPL | Executed | Verified |
| WATCH-12 | P2 (AC1) Ingestion reads watchlist symbols | Follow-up PR | Deferred |
| WATCH-13 | P2 (AC2) Ingestion falls back to env when empty | Follow-up PR | Deferred |
| WATCH-14 | P1 (AC12) Star toggle beside the search adds/removes the shown symbol | Executed | Verified |

**ID format:** `WATCH-NN`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 14 total; **12 in scope for #45 (WATCH-01…11 + WATCH-14, P1)**, WATCH-12/13 deferred
to the P2 follow-up PR. 0 unmapped.

> **WATCH-14 added mid-Execute (2026-08-17, user request).** Retyping a symbol into the sidebar
> after finding it via search was the obvious friction once the feature was usable. Folded into
> #45 rather than a follow-up because the feature had not shipped yet. It also motivated lifting
> `useWatchlist` into `-Home.tsx` (one shared instance, one GET) — the search shortcut and the
> sidebar mutate the same list, and the dashboard was previously issuing two identical requests.

---

## Success Criteria

- [ ] A tracked-ticker set survives a page reload and a server restart (it's in Postgres).
- [ ] Adding, removing, and selecting from the sidebar all work end-to-end with the dashboard.
- [ ] Ingestion (when enabled) pulls the watchlist, falling back to env when it's empty.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, and `npm run test:e2e` are green.
