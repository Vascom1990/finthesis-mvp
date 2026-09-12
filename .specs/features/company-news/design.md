# Company News (P1) Design

**Spec**: `.specs/features/company-news/spec.md` (P1 only — the default cached feed)
**Status**: Draft
**Conforms to**: AD-001…AD-008 (`.specs/STATE.md`). No decisions superseded.

---

## Architecture Overview

P1 is a straight application of the existing stacked-panel pattern (Overview / Dividends /
Filings): a best-effort provider client → a cache-aside endpoint → a feature-owned frontend panel.
News is **not** US/CIK-gated (unlike EDGAR), so it does **not** reuse `_edgar_cached`; it gets a
small dedicated cache-aside flow reusing the same primitives (`_cache_is_fresh`, `_rehydrate`,
`store`).

```mermaid
graph TD
    A[News panel] -->|getNews symbol| B[GET /api/news/:symbol]
    B --> C{fresh cache?}
    C -->|yes| D[rehydrate + return]
    C -->|no| E[finnhub.fetch_company_news]
    E -->|articles| F[normalize, cap 20, cache, return]
    E -->|None failure| G{stale cache?}
    G -->|yes| D
    G -->|no| H[200 news: empty]
```

---

## Code Reuse Analysis

### Existing components to leverage

| Component | Location | How to use |
| --------- | -------- | ---------- |
| Provider contract (best-effort, `requests`, `settings`, `NamedTuple`, logger) | `backend/providers/sec_edgar.py` | Mirror for `finnhub.py` |
| `settings.finnhub_api_key` | `backend/config.py:32` | Read key (already wired by #29); no `.env.example` change |
| `store.read_payload` / `write_payload` | `backend/store.py` | Cache-aside for `payload_type="news"` |
| `_cache_is_fresh`, `_rehydrate` | `backend/main.py:328,339` | Reuse in the news cache-aside flow |
| Pydantic response models | `backend/main.py:143,180` | Mirror `DividendsResponse`/`FilingsResponse` shape |
| `useResource` hook | `frontend/src/hooks/useResource.ts` | Drives `useNews` (single-key: symbol) |
| `Panel` + shadcn primitives | `frontend/src/components/` | Panel framing + loading/error states |
| `toErrorMessage`, `API_URL` | `frontend/src/lib/http.ts` | api.ts + error mapping |
| Dividends feature trio | `frontend/src/features/dividends/` | Template for the news feature folder |

### Integration points

| System | Integration |
| ------ | ----------- |
| FastAPI app | New `@app.get("/api/news/{symbol}")` in `main.py`, `db: DbDep` for cache |
| Cache store | One `cached_payloads` row per symbol at `payload_type="news"` |
| React App | `useNews(ticker)` + `<News/>` added to the panel stack in `App.tsx` |

---

## Components

### `finnhub` provider client
- **Purpose**: Fetch + normalize a symbol's recent company news from Finnhub (best-effort).
- **Location**: `backend/providers/finnhub_client.py`
- **Interfaces**:
  - `fetch_company_news(symbol: str, *, days: int = 30) -> list[NewsArticle] | None`
    — GETs `https://finnhub.io/api/v1/company-news?symbol=&from=&to=&token=`; `from = today-days`,
    `to = today`. Returns normalized articles (deduped by url, newest-first) on success (possibly
    empty), or `None` on any failure or missing key (best-effort, never raises).
  - `NewsArticle(NamedTuple)`: `headline: str`, `source: str`, `url: str`, `published: datetime` (aware UTC).
- **Normalization rules**: map Finnhub `headline`/`source`/`url`/`datetime`(unix s → aware UTC);
  **skip** items missing headline, url, or a valid timestamp; **de-dupe** by url keeping newest;
  sort newest-first. `None`/missing key → log + return `None`.
- **Dependencies**: `requests`, `settings.finnhub_api_key`, `logging`.
- **Reuses**: sec_edgar's structure (timeout const, best-effort try/except, module logger).

### `get_news` endpoint + `NewsItem`/`NewsResponse`
- **Purpose**: Serve the cached, capped, normalized default news feed.
- **Location**: `backend/main.py`
- **Interfaces**: `get_news(symbol: str, db: DbDep) -> NewsResponse`
  - Cache-aside: fresh (`< NEWS_TTL = 30 min`) cache → rehydrate + return.
  - Miss → `finnhub.fetch_company_news(sym, days=30)`. `None` → stale cache if present, else
    `NewsResponse(symbol, news=[])`. Articles → build items, **cap `[:20]`**, cache the response, return.
  - Always 200 (AD-005); never 500 (AD-006).
- **Models**:
  - `NewsItem`: `headline: str`, `source: str`, `url: str`, `datetime: str` (ISO 8601 UTC).
  - `NewsResponse`: `symbol: str`, `news: list[NewsItem]` (newest-first; empty normal).
- **Reuses**: `_cache_is_fresh`, `_rehydrate`, `store`, `normalize_ticker`.

### `formatRelativeTime` util
- **Purpose**: Turn an ISO datetime into `just now` / `Nm ago` / `Nh ago` / `Nd ago` / absolute date.
- **Location**: `frontend/src/features/news/relativeTime.ts`
- **Interface**: `formatRelativeTime(iso: string, now?: Date): string` (injectable `now` for tests).
  Invalid/unparseable input → returns the raw string (degrade, never "NaN").
- **Reuses**: none (pure function).

### News feature (frontend)
- **Location**: `frontend/src/features/news/`
- `api.ts`: `NewsItem`, `NewsResponse` interfaces (mirror backend); `getNews(symbol): Promise<NewsResponse>`.
- `useNews.ts`: `useNews(symbol)` → `useResource(getNews, symbol)` → `{ news, loading, error }`.
- `News.tsx`: presentational panel — headline (link, new tab, `rel="noopener noreferrer"`), source,
  relative time; `loading`/`error`/empty ("No recent news for this symbol.") states; scrollable list.
- **App wiring**: `App.tsx` adds `useNews(ticker)` and `<News .../>` in the stack.

---

## Data Models

```typescript
// frontend/src/features/news/api.ts — mirrors backend main.NewsItem / NewsResponse
export interface NewsItem { headline: string; source: string; url: string; datetime: string; }
export interface NewsResponse { symbol: string; news: NewsItem[]; } // newest-first; empty normal
```

---

## Error Handling Strategy

| Scenario | Handling | User impact |
| -------- | -------- | ----------- |
| Missing `FINNHUB_API_KEY` | Provider logs + returns `None` → endpoint 200 empty | "No recent news for this symbol." |
| Provider HTTP/timeout/parse error | Best-effort `None` → stale cache or 200 empty | Stale news, or empty panel; never an error toast |
| Malformed article (no headline/url/ts) | Skipped in normalization | Fewer rows; panel still renders |
| Quiet/unknown/non-US symbol | Provider returns `[]` → 200 empty (cached) | Empty message |
| Frontend malformed `datetime` | `formatRelativeTime` returns raw string | Shows raw value, no crash |
| Network down (frontend) | `useResource` → `toErrorMessage` | Error state in panel |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| Provider `None` (failure) vs `[]` (success-empty) must be distinct or a transient outage overwrites good cache with empty | `finnhub.py` / `get_news` | Losing cached news on a blip | Contract: failure → `None` (never cached); only a successful fetch (incl. genuine `[]`) is cached |
| `datetime` is a Python builtin; using it as a Pydantic field name shadows nothing at runtime but reads oddly | `main.NewsItem` | Readability | Field name `datetime` matches the spec's API contract; scoped to the model, acceptable |
| No test currently exercises a keyless provider path | new | Silent 500 risk if mishandled | Provider unit test asserts missing-key → `None`; endpoint test asserts 200 empty |

---

## Tech Decisions (non-obvious)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Cache-aside helper | Dedicated news flow, not `_edgar_cached` | News isn't CIK/US-gated; reuses `_cache_is_fresh`/`_rehydrate`/`store` without EDGAR's 404 semantics |
| What gets cached | The capped 20-item response | P1 has no server-side filtering (unlike filings); custom P2 queries are uncached, so the full block isn't needed |
| Provider failure signal | `None` = failure, `[]` = success-empty | Prevents a transient outage from caching an empty feed over good data |
| Relative time location | `features/news/` (not `lib/`) | Feature-owned per CLAUDE.md; promote to `lib/` only if a second feature needs it |

> No new project-level (AD) decisions — P1 conforms to the existing AD-001…AD-008.

---
---

# Company News (P2) Design — browsing: date range + count + pagination

**Ticket**: [#79](https://github.com/Vascom1990/finthesis-mvp/issues/79) (follow-up to #38)
**Spec**: `.specs/features/company-news/spec.md` — P2 story, **NEWS-11…16**
**Status**: Draft
**Conforms to**: AD-001…AD-008, AD-015 (`.specs/STATE.md`). Adds AD-017 (calendar dependency).
No decisions superseded.

> **Note on the P1 section above:** it was written against the pre-migration Python/FastAPI
> tree (`backend/main.py`, Pydantic, `requests`). The behaviour it describes shipped and still
> holds, but the file paths and types are now the TanStack Start equivalents
> (`src/routes/api/news/$symbol.ts`, zod, `fetch`). This P2 section is written against the
> **current** TypeScript tree.

---

## Architecture Overview

P2 adds a **second, uncached mode** to the endpoint that already exists, and a collapsed
filter/pagination shell around the panel that already exists. Nothing in P1's path changes
shape: with no query params the route behaves exactly as it does today (AD-002's 30-min
cache-aside), so existing cache rows stay valid and the response schema is untouched.

The single new backend concept is the **query mode**: the presence of any of `from` / `to` /
`count` switches the route from `cachedFetch` to a direct provider call that neither reads nor
writes the cache (AD-008).

```mermaid
graph TD
    A[News panel] -->|no params| B[GET /api/news/:symbol]
    A -->|from,to,count| B
    B --> P[parseNewsQuery]
    P -->|422| E1[ApiError: bad range / count below 1]
    P -->|mode default| C[cachedFetch — 30-min TTL, P1 path unchanged]
    P -->|mode custom| D[fetchCompanyNews symbol, range]
    C --> R[200 symbol, news]
    D -->|articles| F[slice to count, schema.parse]
    D -->|null failure| G[200 empty — no stale fallback, custom is never cached]
    F --> R
    G --> R
    R --> H[NewsList — client-side pagination, zero extra provider calls]
```

**Why custom queries skip the cache (AD-008), restated for this design:** the cache is keyed
`(symbol, payload_type)` with one row per symbol. Caching custom queries would either need
`payload_type` to encode the range+count — multiplying row cardinality per symbol without
bound — or it would let an arbitrary historical window overwrite the default feed every other
visitor sees. Live-fetching the rare custom query is the cheaper correctness choice.

---

## Code Reuse Analysis

### Existing components to leverage

| Component | Location | How to use |
| --------- | -------- | ---------- |
| `cachedFetch` | `src/server/cacheAside.ts:58` | Unchanged — still the default-mode path; custom mode simply doesn't call it |
| `ApiError` + `withApiErrors` | `src/server/http-errors.ts` | 422 for an invalid range / `count < 1`, mapped by the existing wrapper |
| `NewsResponseSchema` | `src/server/schemas.ts:141` | **Unchanged** — both modes return `{ symbol, news[] }`, so no cache-shape migration |
| `fetchCompanyNews` | `src/server/providers/finnhub.ts:107` | Its `days` param (unused by any caller) becomes an optional explicit range |
| `getJson`'s `params` option | `src/lib/http.ts:43` | Already builds a query string and drops `undefined` values — no new HTTP plumbing |
| `useResource` + composite-key encoding | `src/hooks/useResource.ts`, pattern from `src/features/filings/useFilings.ts:6` | `useNews(symbol, query)` encodes `(symbol, from, to, count)` into one newline-joined key |
| `SegmentedControl` | `src/components/SegmentedControl.tsx` | The 5 / 10 / 15 / 20 items-per-page selector — no new component |
| `Panel`, `Button`, `Input` | `src/components/`, `src/components/ui/` | Filter row framing and controls |
| `radix-ui` unified package | already a dependency (`button.tsx` imports `Slot` from it) | Popover primitive needs **no** new dependency |
| `React.lazy` + `Suspense` chart pattern | `src/features/price/PriceHistory.tsx` | Same technique for the filter block, keeping `react-day-picker` out of the initial chunk |
| PGlite test harness | `src/test/db.ts` (AD-015) | Available if a route test needs a real DB; the existing news route test mocks the store instead and stays that way |

### Integration points

| System | Integration |
| ------ | ----------- |
| Existing route | `getNews(symbol, searchParams?)` — the optional second arg keeps every current call site and test valid |
| Cache store | **No new rows, no new `payload_type`.** Custom mode never touches the store |
| Dashboard | `-Home.tsx` owns `newsQuery` state (fetch-affecting) and passes it to `useNews` + `<News>` |
| Mock providers | `src/server/mock-data/finnhub.ts` must honour the requested `from`/`to` and return enough items for pagination to be observable in e2e |

---

## Components

### `parseNewsQuery` — query parsing, validation, clamping

- **Purpose**: Turn raw search params into a validated, clamped query mode. Pure, so the route
  stays thin and every NEWS-11/13/14 edge case is a cheap unit test.
- **Location**: `src/server/newsQuery.ts` (new)
- **Interfaces**:
  - `type NewsQueryMode = { mode: 'default' } | { mode: 'custom'; from: string; to: string; count: number }`
  - `parseNewsQuery(params: URLSearchParams, now?: Date): NewsQueryMode` — `now` injectable for tests
  - Constants: `NEWS_COUNT_CAP = 200`, `NEWS_HISTORY_DAYS = 365`, `NEWS_DEFAULT_LIMIT = 20`
- **Rules**:

  | Input | Outcome |
  | ----- | ------- |
  | none of `from` / `to` / `count` present | `{ mode: 'default' }` — P1 path, cached |
  | any of them present | `{ mode: 'custom', ... }` — live, uncached |
  | only one of `from` / `to` | **422** "from and to must be provided together" (Finnhub always needs both) |
  | `from` / `to` not `YYYY-MM-DD`, or not a real calendar date | **422** |
  | `from` later than `to` | **422** |
  | `count` not an integer, or `< 1` | **422** (NEWS-14: below-range is rejected, not clamped) |
  | `count` greater than `NEWS_COUNT_CAP` | **clamped** to 200 (NEWS-14: soft cap) |
  | `count` absent, range present | defaults to `NEWS_COUNT_CAP` — the range is the stated intent; the cap only bounds it |
  | `count` present, range absent | range defaults to the last 30 days (AD-004's window) |
  | `from` earlier than `today − NEWS_HISTORY_DAYS` | clamped forward to that bound |
  | `to` later than today | clamped back to today |

- **Dependencies**: `ApiError`. No zod schema — see Tech Decisions.
- **Reuses**: `ApiError`'s existing 422 mapping.

> **Why the server clamps the window too, when NEWS-11 only asks the *picker* to clamp:** the
> picker is a UI affordance, not a boundary. A hand-crafted URL asking for 2019 would otherwise
> send Finnhub a request it cannot serve and spend a quota call for nothing.

### `getNews` — the route

- **Purpose**: Dispatch on query mode; keep the P1 path byte-identical.
- **Location**: `src/routes/api/news/$symbol.ts` (modified)
- **Interfaces**: `getNews(symbolParam: string, searchParams?: URLSearchParams): Promise<Response>`
  - Handler becomes `GET: ({ request, params }) => getNews(params.symbol, new URL(request.url).searchParams)`
  - `mode: 'default'` → the existing `cachedFetch(...)` block, unchanged
  - `mode: 'custom'` → `fetchCompanyNews(sym, { from, to })`; `null` → `200 { news: [] }`;
    articles → slice to `count` → `NewsResponseSchema.parse` → return. **No store read, no store write.**
- **Dependencies**: `parseNewsQuery`, `fetchCompanyNews`, `NewsResponseSchema`, `withApiErrors`.
- **Reuses**: the item-mapping currently inline in `build:` — extracted to a local
  `toItems(articles, limit)` used by *both* modes so the two paths cannot drift.

### `fetchCompanyNews` — provider

- **Purpose**: Accept an explicit range instead of only "last N days".
- **Location**: `src/server/providers/finnhub.ts` (modified)
- **Interfaces**:
  - `export interface NewsRange { from: string; to: string }` — both `YYYY-MM-DD`
  - `fetchCompanyNews(symbol: string, range?: NewsRange): Promise<NewsArticle[] | null>`
  - Absent `range` → current behaviour (`today − DEFAULT_DAYS` … `today`), so the default feed
    is unchanged.
- **Dependencies**: unchanged (`settings.finnhubApiKey`, `_internal.httpGetJson`).
- **Reuses**: the existing `normalize` / `toArticle` pipeline verbatim — de-dupe, skip-malformed
  and newest-first sorting all apply to a custom window for free.
- **Note**: this **replaces** the `days: number = DEFAULT_DAYS` parameter. Verified there is
  exactly one caller (the route) on both `develop` and `feature/50`, passing no second
  argument, so no call site breaks.

### `NewsFilters` — the filter block (lazy)

- **Purpose**: Collect a draft range + count and emit it on **Apply**.
- **Location**: `src/features/news/NewsFilters.tsx` (new)
- **Interfaces**: `NewsFiltersProps { query: NewsQuery; onApply(q: NewsQuery): void; onReset(): void }`
- **Behaviour**:
  - shadcn `Calendar` in `mode="range"` inside a `Popover`, with
    `disabled={{ before: today − 1yr, after: today }}` so out-of-window days are
    non-selectable (NEWS-11).
  - `count` is a free-text `Input` (`inputMode="numeric"`); over-cap and `< 1` are surfaced
    inline before submit, and the server re-validates regardless.
  - **Apply-gated, not live**: custom queries are uncached and hit Finnhub's 60-calls/min free
    tier directly, so typing must not fetch. `Reset` returns to the default cached feed.
- **Dependencies**: `react-day-picker` (via the vendored calendar), `radix-ui` Popover.
- **Reuses**: `Button`, `Input`; the `React.lazy` + `Suspense` pattern from `PriceHistory`.

### `NewsList` — the paginated list

- **Purpose**: Render one page of the fetched set (NEWS-15/16).
- **Location**: `src/features/news/NewsList.tsx` (new — extracted from `News.tsx`'s `<ul>`)
- **Interfaces**: `NewsListProps { items: NewsItem[]; pageSize: number }`
- **Behaviour**: owns `page` only. `totalPages = max(1, ceil(items.length / pageSize))`; the
  rendered page is `min(page, totalPages)`, so shrinking results can never strand the view on
  an empty page. Prev/next + "Page X of Y". Fewer items than `count` simply means fewer pages
  (NEWS-16) — no padding, no warning.
- **Reuses**: the existing list markup and `formatRelativeTime` verbatim.

### `News` — the panel shell (modified)

- **Location**: `src/features/news/News.tsx`
- **Interfaces**: `NewsProps { news, loading, error, query: NewsQuery, onQueryChange(q): void }`
- **Behaviour**:
  - A "Browse" disclosure button (`aria-expanded`) mounts the lazy `NewsFilters`.
  - Owns `pageSize` (default 10) via `SegmentedControl` — **persists** across queries.
  - Renders `<NewsList key={queryKey} items pageSize />` where `queryKey` encodes symbol +
    query, so a **new query remounts the list at page 1** while the chosen page size survives.
    No `useEffect` for derived or reset state (per `vercel-react-best-practices`).

### Frontend api + hook (modified)

- `src/features/news/api.ts`: add `export interface NewsQuery { from?: string; to?: string; count?: number }`;
  `getNews(symbol, query?)` passes `params` to the existing `getJson`.
- `src/features/news/useNews.ts`: `useNews(symbol, query?)` encodes the four fields into one
  newline-joined key and decodes in a module-level fetcher — the `useFilings` pattern, keeping
  `useResource`'s stable-reference contract.
- `src/routes/-Home.tsx`: `const [newsQuery, setNewsQuery] = useState<NewsQuery>({})`, feeding
  `useNews(ticker, newsQuery)` and `<News query onQueryChange />`.

### Vendored UI (do not hand-edit — CLAUDE.md)

- `src/components/ui/calendar.tsx`, `src/components/ui/popover.tsx` via
  `npx shadcn@latest add calendar popover`. New runtime dependency: `react-day-picker`.

---

## Data Models

```typescript
// src/server/newsQuery.ts — the only new server type
export type NewsQueryMode =
  | { mode: 'default' }
  | { mode: 'custom'; from: string; to: string; count: number } // from/to: YYYY-MM-DD

// src/server/providers/finnhub.ts
export interface NewsRange { from: string; to: string }

// src/features/news/api.ts — all fields optional; {} means "the default cached feed"
export interface NewsQuery { from?: string; to?: string; count?: number }
```

`NewsItem` / `NewsResponse` are **unchanged**. No DB migration, no new `payload_type`.

---

## Error Handling Strategy

| Scenario | Handling | User impact |
| -------- | -------- | ----------- |
| Only one of `from`/`to` | `ApiError(422)` from `parseNewsQuery` | Inline panel error; the picker cannot produce this state |
| `from` later than `to`, or a malformed date | `ApiError(422)` | Inline panel error |
| `count < 1` or non-integer | `ApiError(422)` (NEWS-14) | Inline validation before submit; server rejects a crafted URL |
| `count > 200` | Silently clamped to 200 | Up to 200 items, no error |
| Range beyond Finnhub's ~1yr history | Clamped server-side; picker disables those days | Results start at the window edge |
| Provider fails on a custom query | `200 { news: [] }` — **no** stale-cache fallback (custom queries never populate it) | "No recent news for this symbol."; the default feed is unaffected |
| Custom query returns fewer than `count` | Show what exists (NEWS-16) | Fewer pages |
| Page size changed so the current page no longer exists | Page clamped to `totalPages` | View lands on the last page, never blank |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| **Merge conflict with open PR #87** — it edits `fetchCompanyNews`'s body (`fetchJsonWithStatus`, `isRateLimitStatus`) and the news route: the same two files P2 changes | `src/server/providers/finnhub.ts`, `src/routes/api/news/$symbol.ts` | Textual conflict on rebase | Changes sit in disjoint parts of the function (signature + param building vs. status handling); rebase onto `develop` once #87 merges, before opening this PR. Flagged, not avoidable. |
| **Uncached custom queries burn the Finnhub free tier** (60 calls/min) | new custom path | Quota exhaustion degrades the default feed for everyone | Apply-gated (no fetch-on-type), `count` capped at 200, one call per Apply. Accepted per AD-008. |
| **New runtime dependency** `react-day-picker` → `date-fns@4` + `@date-fns/tz` | `package.json` | Larger initial bundle for a non-core panel | `NewsFilters` is `React.lazy`-loaded behind the collapsed "Browse" toggle, so it never enters the initial chunk (the rule CLAUDE.md already applies to Recharts). Recorded as **AD-017**. |
| **Mock provider ignores `from`/`to`** and returns only 3 recent items | `src/server/mock-data/finnhub.ts:32` | e2e cannot exercise a past range or observe pagination | Task: generate items *inside* the requested window, enough (≈12) for multi-page assertions. |
| **`docs/specs/` vs `.specs/` divergence** — PR #87 added a parallel `docs/specs/` tree whose `STATE.md` restarts AD numbering at AD-001, colliding with `.specs/STATE.md`'s AD-001…AD-016 | `docs/specs/STATE.md` (on `feature/50`) | Two decision logs with clashing IDs; "AD-004" becomes ambiguous | **Out of scope here** — flagged for the #87 review. This ticket keeps writing to `.specs/`, the tree `develop` actually has. |
| **Known flaky test** `Dividends.test.tsx > renders the mini bar chart` — pre-existing on `develop`, documented in `context.md` | `src/features/dividends/` | A green-gate judgement call per task | Gate rule carried over from #38: new tests pass AND the only failure is this known flake. |
| `useResource`'s string-key encoding is stretched by a 4-field composite | `src/hooks/useResource.ts` | Stringly-typed keys are easy to get wrong | Follows the existing `useFilings` precedent rather than inventing a second pattern; the hand-rolled fetching layer is already slated for a TanStack Query rewrite (CLAUDE.md "Known rough edges"), which is the right time to fix it properly. |

---

## Tech Decisions (non-obvious)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Query mode signal | Presence of **any** of `from`/`to`/`count` | One endpoint, no `?mode=` flag; the default feed's URL stays exactly what it is today, so existing caches and callers are untouched |
| Response shape for custom queries | Identical `{ symbol, news }` — no echoed range/count | Keeps `NewsResponseSchema` unchanged, so cached P1 rows never fail rehydration; the client already knows what it asked for |
| Param validation | Hand-rolled pure module, not a zod schema | Three scalar params with bespoke rules (one clamps, one rejects, one is a pair); clearer 422 messages than a flattened `ZodError` |
| `count` default when only a range is given | The cap (200) | The range is the user's stated intent; the cap is a guard, not a display preference |
| Date picker | shadcn `Calendar` + Popover (`react-day-picker`) | **User-chosen** over native `input[type=date]`: consistent with the design system, real range selection with disabled days; cost accepted and mitigated by lazy-loading |
| Pagination state placement | `pageSize` in `News`, `page` in `NewsList` remounted by `key` | Page size is a durable preference; page number is per-result-set. `key`-based reset avoids a `useEffect` for derived state |
| Filter state placement | `from`/`to`/`count` lifted to `-Home.tsx`; `page`/`pageSize` stay in the panel | Matches the house split: fetch-affecting state lives with the hook call (`useFilings`), display-only state lives in the panel (`Statements`) |
| Apply button vs. live filtering | Explicit Apply | Custom queries are uncached provider calls; fetch-on-type would multiply quota use. Also how NEWS-12's "when the user *applies*" reads |

> **New project-level decision:** AD-017 (first UI dependency added post-migration — vendored
> shadcn calendar + `react-day-picker`, lazy-loaded behind a disclosure). Appended to
> `.specs/STATE.md`.
