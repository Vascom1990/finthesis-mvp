# Watchlist Design

**Spec**: `.specs/features/watchlist/spec.md`
**Context**: `.specs/features/watchlist/context.md`
**Status**: Approved (A1 confirmed by user 2026-08-10)

Scope: **P1 only** (WATCH-01…11). P2 ingestion coupling (WATCH-12/13) is a separate follow-up
PR (STATE.md AD-016) and is intentionally absent from this design.

---

## Architecture Overview

A thin new vertical slice alongside the existing ones: a `watchlist` DB table → a small
server-side data module → a multi-method `/api/watchlist` route → a `useWatchlist` client hook →
a `WatchlistSidebar` component wired into `-Home.tsx`. The only cross-cutting change is lifting
the **active ticker** out of `useStockHistory`'s internal default so the sidebar can drive it.

```mermaid
graph TD
    U[User] -->|add / remove / select| SB[WatchlistSidebar]
    SB -->|add/remove| WH[useWatchlist hook]
    SB -->|select symbol| HOME[Home: activeTicker state]
    WH -->|GET/POST/DELETE| API[/api/watchlist route/]
    API --> WL[server/watchlist.ts]
    WL --> DB[(watchlist table)]
    HOME -->|activeTicker| PANELS[overview / prices / statements / dividends / filings / news hooks]
```

---

## Approach decision (active-ticker startup wiring)

The dashboard's active ticker is currently seeded synchronously inside
`useStockHistory(DEFAULT_PERIOD, DEFAULT_TICKER)`. AC11 requires it to default to the first
watchlist item (or `AAPL` when empty), but the watchlist loads asynchronously. Three ways:

- **A1 (chosen) — Gate the dashboard on a resolved active ticker.** Home owns
  `activeTicker: string | null`, starting `null`. The sidebar renders immediately; the dashboard
  panels render once `activeTicker` resolves. A one-shot resolver sets
  `activeTicker = symbols[0] ?? 'AAPL'` when the watchlist first loads, unless the user already
  clicked a symbol. **Pro:** no throwaway fetch, no visible AAPL→first-item flash, satisfies AC11
  cleanly. **Con:** the panels' feature hooks must accept the ticker only once resolved (a brief
  skeleton/empty frame before first paint).
- A2 — Keep `AAPL` synchronous, switch via effect after the watchlist loads. **Con:** every visit
  whose first item ≠ AAPL does an AAPL fetch then re-fetches the real one (double load + flash).
- A3 — Watchlist is additive only; active ticker stays AAPL, clicking just loads. **Con:** fails
  AC11 / D3. Rejected.

**A1 confirmed with user before detailing tasks** (see closing note).

---

## Code Reuse Analysis

### Existing components to leverage

| Component | Location | How to use |
| --------- | -------- | ---------- |
| `withApiErrors` + `ApiError` | `src/server/http-errors.ts` | Wrap the route; `throw new ApiError(422, …)` for validation/cap |
| `normalizeTicker` | `src/server/providers/index.ts` | Trim+uppercase on add/delete for consistent dedupe |
| `cachedPayloads` table pattern | `src/server/db.ts` | Mirror `pgTable` + `unique(...)` for the new `watchlist` table |
| `onConflictDoNothing` (Drizzle) | (new use) `store.ts` uses `onConflictDoUpdate` | Race-safe idempotent add against the unique constraint |
| `Panel` | `src/components/Panel.tsx` | Frame the sidebar's loading/error/content states consistently |
| `Button`, `Input` (shadcn) | `src/components/ui/` | Add form + remove buttons; never hand-edit these |
| `useResource` shape | `src/hooks/useResource.ts` | Reference for load/loading/error; watchlist needs a mutate-capable variant |
| `getJson` + `ApiRequestError` + `toErrorMessage` | `src/lib/http.ts` | Extend with `postJson`/`deleteJson`; reuse error mapping |
| zod response schema pattern | `src/server/schemas.ts` | Add `WatchlistResponseSchema` |
| pglite test harness | `src/test/db.ts` `createTestDb()` | Server-side watchlist tests; table arrives via the generated migration |
| MOCK_PROVIDERS e2e | `e2e/`, `src/server/config.ts` | e2e runs against a real (disposable) DB — watchlist writes really persist |

### Integration points

| System | Integration method |
| ------ | ------------------ |
| DB | New `watchlist` table in `db.ts`; migration in `drizzle/` applied by `scripts/migrate.ts` (CI runs it before e2e) |
| API routes | New file-based route `src/routes/api/watchlist.ts` (GET/POST) + `src/routes/api/watchlist/$symbol.ts` (DELETE) |
| Dashboard | `-Home.tsx` lifts active ticker; `WatchlistSidebar` mounted in a new responsive shell |

---

## Components

### `watchlist` table (data model)

- **Purpose**: Persist the global set of tracked symbols.
- **Location**: `src/server/db.ts`
- **Schema**:
  ```typescript
  export const watchlist = pgTable(
    'watchlist',
    {
      id: serial('id').primaryKey(),
      symbol: varchar('symbol', { length: 32 }).notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [unique('uq_watchlist_symbol').on(t.symbol)],
  )
  ```
- **Reuses**: same column/`unique` idiom as `cachedPayloads`. Global (no user column) per D1.

### `server/watchlist.ts` (data module)

- **Purpose**: Thin persistence for the watchlist; validation/cap live in the route.
- **Location**: `src/server/watchlist.ts`
- **Interfaces**:
  - `listWatchlist(db): Promise<string[]>` — symbols, `created_at` asc (insertion order)
  - `addToWatchlist(db, symbol): Promise<string[]>` — `insert(...).onConflictDoNothing()`, return `listWatchlist`
  - `removeFromWatchlist(db, symbol): Promise<string[]>` — `delete where symbol=…`, return `listWatchlist`
  - `countWatchlist(db): Promise<number>` — for the soft-cap check
- **Dependencies**: Drizzle `db`, `watchlist` table.
- **Reuses**: `StoreDb`-style generic so pglite tests and the pooled client both work (mirror `store.ts`).

### `/api/watchlist` route (GET, POST)

- **Purpose**: List and add.
- **Location**: `src/routes/api/watchlist.ts`
- **Behavior**:
  - `GET` → `200 { symbols }` (WATCH-01)
  - `POST { symbol }` → normalize; **422** if empty/whitespace or > 32 chars (WATCH-04); **422** if
    at cap (50) and symbol not already present (WATCH-05); else add (idempotent, WATCH-02/03);
    return `200 { symbols }`.
- **Reuses**: `withApiErrors`, `ApiError`, `normalizeTicker`, `WatchlistResponseSchema`, `db`.

### `/api/watchlist/$symbol` route (DELETE)

- **Purpose**: Remove a symbol (path param mirrors existing `$symbol` routes).
- **Location**: `src/routes/api/watchlist/$symbol.ts`
- **Behavior**: normalize; delete if present (idempotent no-op otherwise); `200 { symbols }` (WATCH-06).
- **Reuses**: same as above.

### `WatchlistResponseSchema`

- **Location**: `src/server/schemas.ts`
- **Shape**: `z.object({ symbols: z.array(z.string()) })`.

### `postJson` / `deleteJson`

- **Purpose**: Client helpers for JSON mutations (none exist today — only `getJson`).
- **Location**: `src/lib/http.ts`
- **Interfaces**:
  - `postJson<T>(path, body): Promise<T>` — `fetch` POST, JSON body, same non-2xx → `ApiRequestError` mapping as `getJson`.
  - `deleteJson<T>(path): Promise<T>` — `fetch` DELETE, same mapping.

### `useWatchlist` hook

- **Purpose**: Load the watchlist and expose add/remove that update local state from the response.
- **Location**: `src/features/watchlist/useWatchlist.ts`
- **Interface**:
  ```typescript
  useWatchlist(): {
    symbols: string[]
    loading: boolean
    error: string | null
    loaded: boolean            // true once the initial GET resolves (drives A1's resolver)
    add(symbol: string): Promise<void>
    remove(symbol: string): Promise<void>
  }
  ```
- **Notes**: bespoke (not `useResource`) because of mutations; add/remove set `symbols` from the
  returned list, so no refetch. Surfaces `error` via `toErrorMessage`.

### `WatchlistSidebar` component

- **Purpose**: List symbols; add via a small input; remove per row; select a row to drive the view.
- **Location**: `src/features/watchlist/WatchlistSidebar.tsx`
- **Props**: `{ activeTicker: string | null; onSelect(symbol: string): void }` — owns its own
  `useWatchlist`; calls `onSelect` on row click.
- **Behavior**: empty-state message when no symbols (WATCH-07); add form clears on success
  (WATCH-08); remove updates the list (WATCH-09); the active row is visually marked.
- **Add control (agent discretion, D4/context):** a dedicated lightweight `Input` + `Add` button
  (free text → server normalizes/dedupes). The existing `TickerSearch` stays as the global loader
  and is **not** repurposed — keeps "load any ticker" and "manage my list" as distinct actions.
- **Reuses**: `Panel`, `Button`, `Input`.

### `-Home.tsx` changes

- Lift active ticker: `const [activeTicker, setActiveTicker] = useState<string | null>(null)`.
- Feed the existing `useStockHistory` and feature hooks from `activeTicker` (they run once it's set).
- Render `WatchlistSidebar` in a new responsive shell (sidebar left on `lg`, stacked on narrow);
  the existing `columns-2` panels + `PriceHistory` become the main column.
- A1 resolver: when `useWatchlist().loaded` first flips true and the user hasn't selected yet, set
  `activeTicker = symbols[0] ?? 'AAPL'`.

---

## Error Handling Strategy

| Scenario | Handling | User impact |
| -------- | -------- | ----------- |
| Empty/whitespace or > 32-char symbol on add | Route throws `ApiError(422)` | Sidebar shows an inline add error; list unchanged |
| Add when at soft-cap (50) | Route throws `ApiError(422)` with a cap message | Inline error explaining the cap |
| Duplicate add | `onConflictDoNothing` → `200` with unchanged list | No-op, no error |
| Delete absent symbol | No-op → `200` unchanged list | Nothing happens (no error) |
| Watchlist API unreachable | Hook sets `error` via `toErrorMessage`; sidebar renders `Panel error` | Sidebar shows an error; **dashboard still works** (falls back to AAPL) |
| Concurrent identical adds | Unique constraint + `onConflictDoNothing` | Exactly one row |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| Global shared list + e2e writes to a **real** DB | `e2e/`, `src/server/config.ts` (MOCK_PROVIDERS keeps providers mocked but DB is real) | Parallel e2e specs mutating one global list can interfere/flake | Keep watchlist e2e in a single spec file run serially; use unique, self-cleaning symbols; add then remove within the test; assert relative to a known start state, not absolute contents |
| Soft-cap check is count-then-insert (TOCTOU) | `server/watchlist.ts` add path | Two concurrent adds at the boundary could exceed 50 by one | Acceptable for a friends MVP (soft cap, logged assumption); revisit only if it ever matters |
| Lifting active ticker touches Home's core flow | `src/routes/-Home.tsx` | Regressing the existing single-ticker dashboard | A1 keeps `useStockHistory` intact (only its seed moves); existing e2e dashboard specs guard against regressions |
| `db.ts` `drizzle({ schema })` only lists `cachedPayloads` | `src/server/db.ts:39` | `db.query.watchlist` would be unavailable | Use `.select().from(watchlist)` (schema-object-independent) and add `watchlist` to the schema object for cleanliness |

---

## Tech Decisions (non-obvious)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Active-ticker startup wiring | A1 — gate dashboard on resolved ticker | No double-fetch/flash; satisfies AC11 cleanly |
| Mutation response | Return full `{ symbols }` list | Fits hand-rolled hooks; UI renders from response, no refetch (spec assumption) |
| Add control | Dedicated sidebar input, not `TickerSearch` reuse | Keeps "load" vs "manage list" distinct; no provider call on add (D4) |
| Cap/validation placement | Route (422s), store stays thin | Keeps persistence module simple and reusable |
| DELETE via path param | `/api/watchlist/$symbol` | Mirrors existing `$symbol` route convention |

> No new project-level convention introduced; all choices follow existing patterns. AD-016 in
> STATE.md already records the feature-level decisions.
