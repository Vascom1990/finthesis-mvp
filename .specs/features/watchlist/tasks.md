# Watchlist Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its
Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is
the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review,
Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user — do not proceed without it.**

---

**Design**: `.specs/features/watchlist/design.md`
**Status**: Executed 2026-08-17 — T1…T10 implemented, each gated and committed on
`feature/45-watchlist`. Gates at completion: `lint` clean, `typecheck` clean, **382 unit tests**,
**89 e2e tests** (3 browsers + the isolated watchlist project). Awaiting feature-level validation.
**Scope**: P1 (WATCH-01…11) **+ WATCH-14** (star shortcut, added mid-Execute — see spec.md).
P2 (WATCH-12/13, ingestion) remains a separate follow-up PR (AD-016).

| Task | Commit | Tests added |
| ---- | ------ | ----------- |
| T1 watchlist table + migration | `bbc7391` | — (build gate) |
| T2 data module | `f70ffa9` | 8 |
| T3 GET/POST route + schema | `14d9573` | 9 |
| T4 DELETE route | `1713541` | 3 |
| T5 http helpers | `9720014` | 5 |
| T6 feature api | `38fee51` | 4 |
| T7 useWatchlist hook | `9cd2a04` | 6 |
| T8 WatchlistSidebar | `c3a56a7` | 9 |
| T9 dashboard wiring + e2e | `4174dda` | 4 e2e |
| T10 star shortcut | `b0032a9` | 6 + 1 e2e |
| (e2e isolation, infra) | `d88ca53` | — |

---

## Test Coverage Matrix

> Generated from codebase + project guidelines + spec. Guidelines found: `CLAUDE.md`
> ("Conventions" — two test layers: Vitest jsdom/unit/integration + Playwright e2e with
> `MOCK_PROVIDERS`), `e2e/README.md`, `vitest.config.ts`, `playwright.config.ts`, `package.json`
> scripts. Existing samples: `src/server/store.test.ts` (pglite), `src/routes/api/news/$symbol.test.ts`
> (mocked db+store), `src/features/news/*.test.tsx`, `e2e/dashboard.spec.ts`.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| DB table + migration (`db.ts`, `drizzle/*.sql`) | none | build gate only; migration exercised transitively by the data-module pglite tests | `src/server/db.ts`, `drizzle/` | `npm run db:generate` + `npm run typecheck` |
| Server data module (`server/watchlist.ts`) | unit (pglite) | All branches; 1:1 to WATCH-01/02/03/06 + edge cases (dedup, insertion order, delete-absent no-op, cap count, concurrent-add → one row) | `src/server/*.test.ts` | `npm test` |
| API routes (`routes/api/watchlist*.ts`) | unit/integration (mocked db+store) | Every handler: happy + empty + all error paths (422 empty/>32/cap) + idempotency | `src/routes/api/**/*.test.ts` | `npm test` |
| Shared HTTP helpers (`lib/http.ts`) | unit | Happy + non-2xx → `ApiRequestError` mapping for `postJson`/`deleteJson` | `src/lib/*.test.ts` | `npm test` |
| Feature api (`features/watchlist/api.ts`) | unit | Each function calls the right path/method/body; parses response | `src/features/**/api.test.ts` | `npm test` |
| Feature hook (`features/watchlist/useWatchlist.ts`) | unit (jsdom) | load, add-updates-list, remove-updates-list, error surfaces, `loaded` flag | `src/features/**/use*.test.tsx` | `npm test` |
| Feature component (`WatchlistSidebar.tsx`) | unit (jsdom) | renders list, empty state, add (clears on success), remove, select→onSelect, active row marked, inline add-error | `src/features/**/*.test.tsx` | `npm test` |
| Dashboard integration + selection driving panels + persistence (`-Home.tsx`) | e2e | add→appears→reload persists; select→panels load that ticker; remove→gone after reload; default resolves to first item / AAPL | `e2e/*.spec.ts` | `npm run test:e2e` |

**Provenance note:** jsdom reports 0×0, so selection-drives-the-dashboard and persistence-across-reload
are only meaningful in Playwright (per `CLAUDE.md`); hence those ACs are e2e, co-located with the
Home wiring in T9 (merge-forward — the e2e is only writable against the wired Home).

## Gate Check Commands

> Confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit/integration tests only | `npm run typecheck && npm test` |
| Full | After tasks that add/require e2e | `npm run typecheck && npm test && npm run test:e2e` |
| Build | Final phase / config+schema tasks | `npm run lint && npm run typecheck && npm test && npm run build` |

---

## Execution Plan

Phases are ordered and run sequentially; tasks within a phase execute in order.

### Phase 1: Backend data layer

```
T1 → T2
```

### Phase 2: API routes

```
T3 → T4
```

### Phase 3: Client plumbing + feature UI

```
T5 → T6 → T7 → T8
```

### Phase 4: Dashboard integration + e2e

```
T9
```

---

## Task Breakdown

### T1: Add the `watchlist` table + migration

**What**: Add the `watchlist` `pgTable` (global; `symbol` unique, `created_at` default now) to
`db.ts`, add it to the `drizzle({ schema })` object, and generate the migration.
**Where**: `src/server/db.ts`, `drizzle/` (generated)
**Depends on**: None
**Reuses**: `cachedPayloads` table idiom (`pgTable` + `unique(...)`)
**Requirement**: WATCH-01 (foundation for all)

**Tools**: MCP: NONE · Skill: `neon-postgres`

**Done when**:

- [ ] `watchlist` table defined (`id` serial pk, `symbol` varchar(32) notNull, `createdAt` timestamptz default now, `unique('uq_watchlist_symbol')`)
- [ ] Added to the `schema` object passed to `drizzle(...)`
- [ ] `npm run db:generate` produces a new `drizzle/*.sql` containing the table (committed)
- [ ] Gate check passes: `npm run typecheck`

**Tests**: none · **Gate**: quick (typecheck) + `npm run db:generate`

---

### T2: `server/watchlist.ts` data module

**What**: `listWatchlist`, `addToWatchlist` (`onConflictDoNothing`), `removeFromWatchlist`,
`countWatchlist`, returning symbols in insertion order — with pglite unit tests.
**Where**: `src/server/watchlist.ts`, `src/server/watchlist.test.ts`
**Depends on**: T1
**Reuses**: `store.ts` `StoreDb` generic + `createTestDb()` harness pattern
**Requirement**: WATCH-01, WATCH-02, WATCH-03, WATCH-06

**Tools**: MCP: NONE · Skill: `neon-postgres`

**Done when**:

- [ ] Functions accept a `StoreDb`-style db param (pglite-compatible)
- [ ] `listWatchlist` returns `string[]` ordered by `created_at` asc
- [ ] `addToWatchlist` is idempotent (duplicate → one row, `onConflictDoNothing`); returns updated list
- [ ] `removeFromWatchlist` deletes if present, no-op otherwise; returns updated list
- [ ] Tests cover: write→read, dedup (case-insensitive input normalized upstream), insertion order, delete-absent no-op, `countWatchlist`, concurrent identical adds → exactly one row
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 6 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T3: `GET`/`POST /api/watchlist` route + response schema

**What**: `routes/api/watchlist.ts` exporting `getWatchlist()` and `postWatchlist(body)`; add
`WatchlistResponseSchema` to `schemas.ts`; normalize, validate (422 empty/>32), soft-cap 50 (422),
idempotent add; return `200 { symbols }`.
**Where**: `src/routes/api/watchlist.ts`, `src/routes/api/watchlist.test.ts`, `src/server/schemas.ts`
**Depends on**: T2
**Reuses**: `withApiErrors`, `ApiError`, `normalizeTicker`, `news/$symbol.test.ts` mock pattern
**Requirement**: WATCH-01, WATCH-02, WATCH-03, WATCH-04, WATCH-05

**Tools**: MCP: NONE · Skill: `api-design-principles`

**Done when**:

- [ ] `WatchlistResponseSchema = z.object({ symbols: z.array(z.string()) })`
- [ ] `GET` returns `200 { symbols }` (empty → `[]`)
- [ ] `POST` adds normalized symbol; idempotent for existing; returns updated list
- [ ] `POST` empty/whitespace or > 32 chars → `422`, nothing persisted
- [ ] `POST` at cap 50 with a new symbol → `422`, nothing persisted
- [ ] Route tests (mock `@/server/db` + `@/server/watchlist`) cover all the above
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 6 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(watchlist): GET/POST /api/watchlist route + schema (#45)`

---

### T4: `DELETE /api/watchlist/{symbol}` route

**What**: `routes/api/watchlist/$symbol.ts` exporting `deleteWatchlist(symbol)`; normalize; delete
if present (idempotent no-op otherwise); return `200 { symbols }`.
**Where**: `src/routes/api/watchlist/$symbol.ts`, `src/routes/api/watchlist/$symbol.test.ts`
**Depends on**: T3
**Reuses**: existing `$symbol` route convention; `withApiErrors`, `normalizeTicker`, `WatchlistResponseSchema`
**Requirement**: WATCH-06

**Tools**: MCP: NONE · Skill: `api-design-principles`

**Done when**:

- [ ] `DELETE` removes the normalized symbol, returns `200 { symbols }`
- [ ] Deleting an absent symbol is a no-op returning `200` with the unchanged list
- [ ] Route tests cover both paths
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 2 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(watchlist): DELETE /api/watchlist/{symbol} route (#45)`

---

### T5: `postJson` / `deleteJson` HTTP helpers

**What**: Add JSON POST/DELETE helpers to `lib/http.ts`, mirroring `getJson`'s non-2xx →
`ApiRequestError` mapping.
**Where**: `src/lib/http.ts`, `src/lib/http.test.ts`
**Depends on**: None
**Reuses**: `getJson`, `ApiRequestError`, `buildUrl`
**Requirement**: WATCH-02, WATCH-06 (client plumbing)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:

- [ ] `postJson<T>(path, body)` sends a JSON body, returns parsed JSON
- [ ] `deleteJson<T>(path)` sends DELETE, returns parsed JSON
- [ ] Both throw `ApiRequestError` with the backend `detail` on non-2xx
- [ ] Tests cover happy path + non-2xx error mapping (mock `fetch`)
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 4 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T6: `features/watchlist/api.ts`

**What**: `getWatchlist()`, `addWatchlist(symbol)`, `removeWatchlist(symbol)` + `WatchlistResponse`
type, calling the endpoints via the http helpers.
**Where**: `src/features/watchlist/api.ts`, `src/features/watchlist/api.test.ts`
**Depends on**: T5
**Reuses**: `features/news/api.ts` shape; `getJson`/`postJson`/`deleteJson`
**Requirement**: WATCH-01, WATCH-02, WATCH-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Three functions hit `/api/watchlist` (GET/POST) and `/api/watchlist/{symbol}` (DELETE)
- [ ] `WatchlistResponse` type exported (`{ symbols: string[] }`)
- [ ] Tests (mock `@/lib/http`) assert correct path/method/body per function
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 3 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T7: `useWatchlist` hook

**What**: Load the watchlist on mount and expose `add`/`remove` that update local state from the
response, plus `loading`/`error`/`loaded`.
**Where**: `src/features/watchlist/useWatchlist.ts`, `src/features/watchlist/useWatchlist.test.tsx`
**Depends on**: T6
**Reuses**: `useResource` load/error idiom; `toErrorMessage`
**Requirement**: WATCH-07, WATCH-08, WATCH-09, WATCH-11 (feeds A1 resolver via `loaded`)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:

- [ ] Loads symbols on mount; exposes `symbols`, `loading`, `error`, `loaded`
- [ ] `add(symbol)` calls the api and sets `symbols` from the returned list
- [ ] `remove(symbol)` calls the api and sets `symbols` from the returned list
- [ ] A failed load/mutation surfaces `error` (via `toErrorMessage`)
- [ ] Tests (mock `./api`) cover load, add, remove, error, `loaded` flag
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 5 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T8: `WatchlistSidebar` component

**What**: Sidebar listing symbols with add input, per-row remove, row-select, empty state, inline
add-error; marks the active row.
**Where**: `src/features/watchlist/WatchlistSidebar.tsx`, `src/features/watchlist/WatchlistSidebar.test.tsx`
**Depends on**: T7
**Reuses**: `Panel`, shadcn `Button`/`Input`
**Requirement**: WATCH-07, WATCH-08, WATCH-09, WATCH-10 (row select → `onSelect`)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:

- [ ] Props `{ activeTicker: string | null; onSelect(symbol): void }`; owns `useWatchlist`
- [ ] Renders the symbol list; empty watchlist → empty-state message
- [ ] Add form adds via the hook and clears on success; shows inline error on failure
- [ ] Remove control removes via the hook
- [ ] Clicking a row calls `onSelect(symbol)`; the active row is visually marked
- [ ] Tests (mock `./useWatchlist`) cover list, empty state, add, remove, select, active marking, add-error
- [ ] Gate check passes: `npm run typecheck && npm test`
- [ ] Test count: ≥ 7 tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(watchlist): sidebar component + hook + api (#45)`

---

### T9: Wire the sidebar into the dashboard + e2e

**What**: Lift `activeTicker` in `-Home.tsx` (null → resolve to `symbols[0] ?? 'AAPL'` once the
watchlist loads, A1), add the responsive sidebar+main shell, mount `WatchlistSidebar`, and add the
end-to-end spec. (Merge-forward: selection-drives-panels + persistence are only testable in a real
browser, so the e2e lands with the wiring it verifies.)
**Where**: `src/routes/-Home.tsx`, `e2e/watchlist.spec.ts`
**Depends on**: T8
**Reuses**: existing `columns-2` panel block + `PriceHistory`; `useStockHistory` (seed moves out); `e2e/dashboard.spec.ts` patterns
**Requirement**: WATCH-10, WATCH-11 (+ end-to-end proof of WATCH-07/08/09)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`, `playwright-cli`

**Done when**:

- [ ] `activeTicker: string | null` starts null; resolves to first watchlist symbol (or `AAPL` if empty) once `useWatchlist().loaded`, unless the user already selected
- [ ] Selecting a sidebar row loads that ticker into all panels; existing `TickerSearch` still works
- [ ] Sidebar renders in a responsive shell (left on `lg`, stacked on narrow); existing dashboard layout intact
- [ ] e2e spec (`e2e/watchlist.spec.ts`, **run serially, self-cleaning symbols, assert relative to start state**) covers: add→appears→reload-persists; select→panels show that ticker; remove→gone after reload; empty→AAPL fallback
- [ ] Existing e2e dashboard specs still pass (no regression)
- [ ] Gate check passes: `npm run lint && npm run typecheck && npm test && npm run test:e2e`
- [ ] Test count: existing suites green + ≥ 3 new e2e assertions

**Tests**: e2e · **Gate**: full (+ build/lint before PR)
**Commit**: `feat(watchlist): drive the dashboard from a persisted sidebar (#45)`

---

### T10: Watchlist toggle beside the ticker search

**What**: A star toggle next to `TickerSearch` that adds the symbol on screen to the watchlist
(or removes it when tracked), so a searched symbol never has to be retyped into the sidebar.
Requires `useWatchlist` to be owned by `-Home.tsx` and passed to `WatchlistSidebar` as a prop —
one shared instance for the resolver, the sidebar and this control (previously two GETs).
**Where**: `src/features/watchlist/WatchlistToggle.tsx`, `src/features/watchlist/WatchlistToggle.test.tsx`,
`src/features/watchlist/WatchlistSidebar.tsx` (+ its test), `src/routes/-Home.tsx`, `e2e/watchlist.spec.ts`
**Depends on**: T9
**Reuses**: `Watchlist` type from `useWatchlist`; shadcn `Button` (`variant="ghost"`, `size="icon"`)
**Requirement**: WATCH-14 (added mid-Execute — see spec.md traceability note)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:

- [ ] `useWatchlist` is called once, in `-Home.tsx`; the sidebar takes it as a prop
- [ ] Toggle adds the shown symbol when untracked, removes it when tracked
- [ ] Tracked state exposed as `aria-pressed`, not by the glyph alone
- [ ] Symbol compared and sent normalized (trim + uppercase), so ` aapl ` matches stored `AAPL`
- [ ] Gate check passes: `npm run lint && npm run typecheck && npm test && npm run test:e2e`
- [ ] Test count: ≥ 6 unit tests + ≥ 1 e2e assertion

**Tests**: unit + e2e · **Gate**: full
**Commit**: `feat(watchlist): add a star shortcut to track the searched symbol (#45)`

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 ──→ T2
Phase 2:  T3 ──→ T4
Phase 3:  T5 ──→ T6 ──→ T7 ──→ T8
Phase 4:  T9
```

Execution is strictly sequential — one task at a time, in order.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: watchlist table + migration | 1 table + generated migration | ✅ Granular |
| T2: data module | 1 module (4 cohesive fns) + tests | ✅ Granular |
| T3: GET/POST route + schema | 1 route file (2 handlers) + 1 schema | ✅ Cohesive |
| T4: DELETE route | 1 route file (1 handler) + tests | ✅ Granular |
| T5: http helpers | 2 cohesive fns, 1 file | ✅ Cohesive |
| T6: feature api.ts | 1 file (3 thin fns) + tests | ✅ Granular |
| T7: useWatchlist hook | 1 hook + tests | ✅ Granular |
| T8: WatchlistSidebar | 1 component + tests | ✅ Granular |
| T9: Home wiring + e2e | 1 component change + 1 e2e spec | ✅ Cohesive (merge-forward) |

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (start) | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | None | (Phase 3 start) | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |

All dependencies point backward. ✅

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| ---- | --------------------------- | --------------- | --------- | ------ |
| T1 | DB table + migration | none (build gate) | none | ✅ OK |
| T2 | Server data module | unit | unit | ✅ OK |
| T3 | API route + schema | unit/integration | unit | ✅ OK |
| T4 | API route | unit/integration | unit | ✅ OK |
| T5 | Shared HTTP helpers | unit | unit | ✅ OK |
| T6 | Feature api | unit | unit | ✅ OK |
| T7 | Feature hook | unit | unit | ✅ OK |
| T8 | Feature component | unit | unit | ✅ OK |
| T9 | Dashboard integration | e2e | e2e | ✅ OK |

No violations. WATCH-10/11 (selection/persistence) are e2e-only by nature (jsdom is 0×0) and
co-located with their wiring in T9 (merge-forward), not deferred.

---

## Requirement Coverage

| Requirement | Task(s) |
| ----------- | ------- |
| WATCH-01 (GET list, empty→[]) | T2, T3 |
| WATCH-02 (POST add) | T2, T3, T5, T6 |
| WATCH-03 (POST idempotent) | T2, T3 |
| WATCH-04 (422 empty/>32) | T3 |
| WATCH-05 (422 cap) | T3 |
| WATCH-06 (DELETE, idempotent) | T2, T4, T5, T6 |
| WATCH-07 (sidebar list + empty) | T7, T8 |
| WATCH-08 (add reflects) | T7, T8, T9 (e2e) |
| WATCH-09 (remove reflects) | T7, T8, T9 (e2e) |
| WATCH-10 (select drives panels) | T8, T9 (e2e) |
| WATCH-11 (default first/AAPL) | T7, T9 (e2e) |

All 11 in-scope requirements mapped. 0 unmapped.
