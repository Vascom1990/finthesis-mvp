# Company News (P1) Tasks

## Execution Protocol (MANDATORY — do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user — do not proceed without it.**

---

**Design**: `.specs/features/company-news/design.md`
**Status**: All tasks ✅ — T1 60c4158, T2 357a720, T3 9c8e7b6, T4 6967839, T5 c45d13f, T6 b30a414, T7 404d0dd. Awaiting Verifier.
**Scope**: P1 only (#38). P2 browsing is a separate follow-up ticket.

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec — confirm before Execute. Guidelines found: `CLAUDE.md` (keep `pytest` green; Vitest for hook logic + component contracts; lint + typecheck clean), `CONTRIBUTING.md`, `frontend/package.json`, `backend/requirements-dev.txt`. No numeric coverage threshold is enforced; the spec ACs + edge cases are the target (matching existing filings/dividends test depth).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Provider client (`backend/providers/finnhub.py`) | unit | All branches; every normalization rule + edge case (missing key→None, HTTP/parse error→None, malformed item skipped, dedupe by url, unix→UTC, newest-first) | `backend/tests/test_finnhub_client.py` | `pytest` (from `backend/`, venv) |
| Endpoint + models (`backend/main.py`) | integration | All P1 endpoint ACs: happy, cap-20, fresh-cache-served, stale-on-failure, no-cache+failure→empty, provider-empty→empty, unknown→empty | `backend/tests/test_api.py` | `pytest` (from `backend/`, venv) |
| Relative-time util (`features/news/relativeTime.ts`) | unit | Every bucket (just now / m / h / d / absolute) + malformed-input degrade | `frontend/src/features/news/relativeTime.test.ts` | `npm test` (from `frontend/`) |
| Feature api (`features/news/api.ts`) | unit | Request URL + returned shape | `frontend/src/features/news/api.test.ts` | `npm test` |
| Hook (`features/news/useNews.ts`) | unit | loading→data; refetch + hide stale on symbol change; backend error surfaced | `frontend/src/features/news/useNews.test.tsx` | `npm test` |
| Panel (`features/news/News.tsx`) | unit | List render (headline link + source + relative time); loading / error / empty states | `frontend/src/features/news/News.test.tsx` | `npm test` |
| App wiring (`frontend/src/App.tsx`) | unit | App mounts with News wired (mocked getNews); existing App test still green | `frontend/src/App.test.tsx` | `npm test` |
| E2E (Playwright) | none | Optional; existing suite covers app structure. A live-backend news e2e needs a Finnhub key — out of scope for #38. | — | — |

## Gate Check Commands

> Generated from codebase — confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick (backend) | After a backend task with unit/integration tests | `cd backend && pytest -q` |
| Quick (frontend) | After a frontend task with unit tests | `cd frontend && npm test` |
| Build | After the final integration task | `cd frontend && npm run lint && npm run typecheck && npm test` **and** `cd backend && pytest -q` |

---

## Execution Plan

Phases run sequentially; tasks within a phase run in order.

### Phase 1: Backend (provider → endpoint)

```
T1 → T2
```

### Phase 2: Frontend building blocks

```
T3 → T4 → T5 → T6
```

### Phase 3: Integration

```
T7
```

---

## Task Breakdown

### T1: Finnhub company-news provider client

**What**: Best-effort client that fetches + normalizes a symbol's recent company news.
**Where**: `backend/providers/finnhub_client.py` (+ `backend/tests/test_finnhub_client.py`) — `_client` suffix follows the `yfinance_client` convention to avoid shadowing the `finnhub` PyPI package
**Depends on**: None
**Reuses**: `backend/providers/sec_edgar.py` structure (requests, timeout const, best-effort try/except, module logger); `config.settings.finnhub_api_key`
**Requirement**: NEWS-01, NEWS-02 (provider side) + edge cases

**Tools**: MCP: NONE · Skill: `fastapi` (backend conventions)

**Done when**:
- [ ] `NewsArticle(NamedTuple)` = `headline, source, url, published(datetime aware UTC)`
- [ ] `fetch_company_news(symbol, *, days=30) -> list[NewsArticle] | None`: GETs Finnhub `company-news` with `from`/`to`/`token`; normalizes; skips items missing headline/url/valid ts; de-dupes by url; newest-first
- [ ] Missing key OR HTTP/parse error → logs + returns `None` (never raises)
- [ ] Gate passes: `cd backend && pytest -q`
- [ ] Test count: ≥7 provider tests pass (no silent deletions)

**Tests**: unit · **Gate**: quick (backend)

---

### T2: `/api/news/{symbol}` endpoint + response models

**What**: Cache-aside news endpoint returning the capped, newest-first feed; never 404/500.
**Where**: `backend/main.py` (+ tests in `backend/tests/test_api.py`)
**Depends on**: T1
**Reuses**: `_cache_is_fresh`, `_rehydrate`, `store.read_payload/write_payload`, `normalize_ticker`; mirrors `DividendsResponse`/`FilingsResponse`
**Requirement**: NEWS-01…NEWS-07

**Tools**: MCP: NONE · Skill: `fastapi`, `api-design-principles`

**Done when**:
- [ ] `NewsItem` (`headline, source, url, datetime:str ISO-UTC`) + `NewsResponse` (`symbol, news:list[NewsItem]`) models added
- [ ] `NEWS_TTL = timedelta(minutes=30)`; `_NEWS_LIMIT = 20`
- [ ] `get_news(symbol, db)`: fresh cache→rehydrate; miss→fetch, cap `[:20]`, cache, return; provider `None`→stale cache else `200 {news:[]}`; provider `[]`→cache+return empty
- [ ] Always 200 (unknown/quiet symbol → empty); never 500
- [ ] Gate passes: `cd backend && pytest -q`
- [ ] Test count: ≥6 new endpoint tests pass (fresh-served-without-provider, stale-on-failure, no-cache+failure→empty, empty→empty, cap-20, happy newest-first) (no silent deletions)

**Tests**: integration · **Gate**: quick (backend)
**Commit**: `feat(news): add cached /api/news endpoint + Finnhub provider (#38)`

---

### T3: Relative-time formatting util

**What**: Pure function turning an ISO datetime into a relative-time label.
**Where**: `frontend/src/features/news/relativeTime.ts` (+ `.test.ts`)
**Depends on**: None
**Reuses**: none (pure util)
**Requirement**: NEWS-08 (relative time) + malformed-datetime edge case

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `formatRelativeTime(iso: string, now?: Date): string` → `just now`(<1m)/`Nm ago`(<1h)/`Nh ago`(<24h)/`Nd ago`(<30d)/absolute date
- [ ] Invalid/unparseable input returns the raw string (no "NaN", no throw)
- [ ] Gate passes: `cd frontend && npm test`
- [ ] Test count: ≥6 tests pass (one per bucket + malformed) (no silent deletions)

**Tests**: unit · **Gate**: quick (frontend)

---

### T4: News feature api module

**What**: Response types + `getNews` axios call.
**Where**: `frontend/src/features/news/api.ts` (+ `api.test.ts`)
**Depends on**: None
**Reuses**: `@/lib/http` (`API_URL`); mirrors `features/dividends/api.ts`
**Requirement**: NEWS-01 (client contract)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `NewsItem`/`NewsResponse` interfaces mirror backend
- [ ] `getNews(symbol): Promise<NewsResponse>` GETs `${API_URL}/api/news/${symbol}`
- [ ] Gate passes: `cd frontend && npm test`
- [ ] Test count: ≥2 tests pass (URL called, shape returned) (no silent deletions)

**Tests**: unit · **Gate**: quick (frontend)

---

### T5: `useNews` hook

**What**: Resource hook wrapping `getNews`, refetching on symbol change.
**Where**: `frontend/src/features/news/useNews.ts` (+ `useNews.test.tsx`)
**Depends on**: T4
**Reuses**: `@/hooks/useResource`; mirrors `features/dividends/useDividends.ts`
**Requirement**: NEWS-10 + loading/error surfacing

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] `useNews(symbol)` → `{ news, loading, error }` via `useResource(getNews, symbol)`
- [ ] Gate passes: `cd frontend && npm test`
- [ ] Test count: ≥3 tests pass (loading→data; refetch+hide-stale on symbol change; error message) (no silent deletions)

**Tests**: unit · **Gate**: quick (frontend)

---

### T6: `News` panel component

**What**: Presentational news panel with list + loading/error/empty states.
**Where**: `frontend/src/features/news/News.tsx` (+ `News.test.tsx`)
**Depends on**: T3, T4
**Reuses**: `@/components/Panel`, shadcn primitives; `formatRelativeTime` (T3); `NewsResponse` type (T4); mirrors `features/dividends/Dividends.tsx`
**Requirement**: NEWS-08, NEWS-09

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] Props `{ news: NewsResponse|null, loading, error }`; each item = headline link (`target="_blank"`, `rel="noopener noreferrer"`) + source + relative time
- [ ] loading / error / empty ("No recent news for this symbol.") states render
- [ ] Gate passes: `cd frontend && npm test`
- [ ] Test count: ≥5 tests pass (list w/ link+source+relative-time; loading; error; empty; item ordering) (no silent deletions)

**Tests**: unit · **Gate**: quick (frontend)

---

### T7: Wire News into the App

**What**: Add `useNews(ticker)` + `<News/>` to the panel stack; update App test.
**Where**: `frontend/src/App.tsx`, `frontend/src/App.test.tsx`
**Depends on**: T5, T6
**Reuses**: existing App composition + panel stack
**Requirement**: NEWS-10 (integration)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] `App.tsx` calls `useNews(ticker)` and renders `<News .../>` in the stack
- [ ] `App.test.tsx` mocks `@/features/news/api` `getNews`; app renders
- [ ] Build gate passes: `cd frontend && npm run lint && npm run typecheck && npm test` **and** `cd backend && pytest -q`
- [ ] Test count: full frontend + backend suites green (no silent deletions)

**Tests**: unit · **Gate**: build
**Commit**: `feat(news): add news panel and wire it into the app (#38)`

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3

Phase 1:  T1 ──→ T2
Phase 2:  T3 ──→ T4 ──→ T5 ──→ T6
Phase 3:  T7
```

Strictly sequential; one task at a time, in order.

**Batch packing:** 7 tasks total → fits a single ~7-task batch → **execute inline** (no sub-agents). Verifier runs automatically after T7.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: Finnhub provider | 1 module + its tests | ✅ Granular |
| T2: news endpoint + models | 1 endpoint + 2 cohesive models (same file) | ✅ Granular |
| T3: relativeTime util | 1 function | ✅ Granular |
| T4: news api | 1 module | ✅ Granular |
| T5: useNews hook | 1 hook | ✅ Granular |
| T6: News panel | 1 component | ✅ Granular |
| T7: App wiring | 1 file change (+ its test) | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (phase start) | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | None | (phase start) | ✅ Match |
| T4 | None | T3 → T4 (sequential, no data dep) | ✅ Match (order only) |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T3, T4 | T5 → T6 (+ uses T3/T4 outputs) | ✅ Match (T3,T4 are earlier in phase) |
| T7 | T5, T6 | T6 → T7 | ✅ Match |

> Note: Phase-2 arrows show execution order; T4 has no data dependency on T3 and T6 depends on T3+T4 — both are earlier in the same phase, so backward-only dependencies hold.

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Provider client | unit | unit | ✅ OK |
| T2 | Endpoint + models | integration | integration | ✅ OK |
| T3 | Util | unit | unit | ✅ OK |
| T4 | Feature api | unit | unit | ✅ OK |
| T5 | Hook | unit | unit | ✅ OK |
| T6 | Panel | unit | unit | ✅ OK |
| T7 | App wiring | unit | unit (build gate) | ✅ OK |

All layers with a required test type include their tests in the same task. No deferral.

---
---

# Company News (P2) Tasks — browsing: date range + count + pagination

## Execution Protocol (MANDATORY — do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user — do not proceed without it.**

---

**Ticket**: [#79](https://github.com/Vascom1990/finthesis-mvp/issues/79)
**Design**: `.specs/features/company-news/design.md` — the **P2** section
**Branch**: `feature/79-news-browsing` (off `develop`)
**Status**: All tasks ✅ — T8 9d6f87a, T9 49d8e9d, T10 921968d, T11 9be67a6, T12 9106147,
T13 4248093, T14 9b2f9de, T15 1607b0f, T16 18d626f, T17 7c2b48d. Verified: **PASS**
(`validation.md`, P2 section) — 6/6 requirements evidenced, 7/7 mutants killed.
**Scope**: P2 only (NEWS-11…16). P1 shipped in #38 and its behaviour must not change.

> **Layout note:** the P1 matrix above targets the pre-migration `backend/` + `frontend/`
> split. Those directories are gone; every command below is the current root-level one.

---

## Test Coverage Matrix

> Generated from codebase, `CLAUDE.md`, `CONTRIBUTING.md`, `package.json` and the spec. No numeric coverage threshold is enforced; the spec ACs + edge cases are the target, matching existing filings/statements depth. Note the two non-interchangeable layers per `CLAUDE.md`: Vitest (jsdom) for hook/component/server logic, Playwright for anything needing real layout or paint.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Query parser (`src/server/newsQuery.ts`) | unit | Every rule in the design's decision table: default mode, custom mode, half-range 422, malformed date 422, `from > to` 422, `count < 1` 422, non-integer 422, over-cap clamp, window clamps, both defaults | `src/server/newsQuery.test.ts` | `npm test` |
| Provider (`src/server/providers/finnhub.ts`) | unit | Explicit range reaches the request URL verbatim; absent range keeps the 30-day default; normalization unchanged | `src/server/providers/finnhub.test.ts` | `npm test` |
| Route (`src/routes/api/news/$symbol.ts`) | integration | Default mode still cached (existing tests stay green); custom mode calls the provider with the range, **never** reads or writes the store, caps at `count`, returns 200-empty on provider failure, 422 on invalid params | `src/routes/api/news/$symbol.test.ts` | `npm test` |
| Feature api (`src/features/news/api.ts`) | unit | Query object → request URL params; `{}` → no query string | `src/features/news/api.test.ts` | `npm test` |
| Hook (`src/features/news/useNews.ts`) | unit | Refetch on query change; refetch on symbol change; stale data hidden while loading; error surfaced | `src/features/news/useNews.test.tsx` | `npm test` |
| Filters (`src/features/news/NewsFilters.tsx`) | unit | Out-of-window days disabled; `count` inline validation (`< 1`, non-numeric, over-cap); Apply emits the draft; Reset clears to `{}` | `src/features/news/NewsFilters.test.tsx` | `npm test` |
| List (`src/features/news/NewsList.tsx`) | unit | Page slicing at each page size; prev/next bounds; "Page X of Y"; fewer-than-count renders what exists; page clamped when size grows | `src/features/news/NewsList.test.tsx` | `npm test` |
| Panel (`src/features/news/News.tsx`) | unit | Disclosure toggles the filter block; page size persists across a query change while the page resets to 1; existing P1 states still render | `src/features/news/News.test.tsx` | `npm test` |
| Dashboard wiring (`src/routes/-Home.tsx`) | unit | Mounts with the news query wired; existing `-Home.test.tsx` stays green | `src/routes/-Home.test.tsx` | `npm test` |
| E2E (Playwright, `MOCK_PROVIDERS=true`) | e2e | Structure + behaviour only (never a specific headline or figure): open Browse, apply a range, page through results, change page size | `e2e/news.spec.ts` | `npm run test:e2e` |
| Vendored shadcn (`src/components/ui/calendar.tsx`, `popover.tsx`) | none | Not hand-written, not hand-edited (CLAUDE.md); covered indirectly through `NewsFilters` | — | — |

## Gate Check Commands

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After any task with unit/integration tests | `npm test` |
| Build | After the final integration task | `npm run lint && npm run typecheck && npm test && npm run test:e2e` |

**Known-flake rule (carried over from #38, see `context.md`):** a gate is green when the new
tests pass **and** the only failure is `Dividends.test.tsx > renders the mini bar chart`, which
is flaky on the `develop` baseline. Any other failure is a real failure.

---

## Execution Plan

Phases run sequentially; tasks within a phase run in order.

### Phase 1: Backend (parser → provider → route)

```
T8 → T9 → T10
```

### Phase 2: Frontend building blocks

```
T11 → T12 → T13 → T14 → T15
```

### Phase 3: Integration + e2e

```
T16 → T17
```

---

## Task Breakdown

### T8: `parseNewsQuery` — query mode parsing, validation, clamping

**What**: Pure module turning search params into a validated, clamped `NewsQueryMode`.
**Where**: `src/server/newsQuery.ts` (+ `src/server/newsQuery.test.ts`)
**Depends on**: None
**Reuses**: `ApiError` (`src/server/http-errors.ts`) and its existing 422 mapping
**Requirement**: NEWS-11 (server-side window clamp), NEWS-13 (mode signal), NEWS-14

**Tools**: MCP: NONE · Skill: `api-design-principles`

**Done when**:
- [ ] `NewsQueryMode = { mode: 'default' } | { mode: 'custom'; from: string; to: string; count: number }` exported
- [ ] `parseNewsQuery(params: URLSearchParams, now?: Date): NewsQueryMode` — `now` injectable, defaults to the real clock
- [ ] Constants exported: `NEWS_COUNT_CAP = 200`, `NEWS_HISTORY_DAYS = 365`, `NEWS_DEFAULT_LIMIT = 20`
- [ ] No params → `{ mode: 'default' }`; any of `from`/`to`/`count` → `{ mode: 'custom' }`
- [ ] `ApiError(422)` for: exactly one of `from`/`to`; a non-`YYYY-MM-DD` or non-calendar date; `from > to`; `count` non-integer or `< 1`
- [ ] `count > 200` clamps to 200; `count` absent (range given) defaults to 200; range absent (count given) defaults to the last 30 days
- [ ] `from` before `today − 365d` clamps forward; `to` after today clamps back
- [ ] Gate passes: `npm test`
- [ ] Test count: ≥12 tests pass, one per row of the design's rule table (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T9: `fetchCompanyNews` accepts an explicit range

**What**: Replace the unused `days` parameter with an optional explicit `{ from, to }` range.
**Where**: `src/server/providers/finnhub.ts` (+ `src/server/providers/finnhub.test.ts`)
**Depends on**: None (independent of T8; ordered first-in-phase for review flow)
**Reuses**: the existing `normalize` / `toArticle` pipeline and `isoDate` helper verbatim
**Requirement**: NEWS-12 (provider side)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `export interface NewsRange { from: string; to: string }` (both `YYYY-MM-DD`)
- [ ] `fetchCompanyNews(symbol: string, range?: NewsRange): Promise<NewsArticle[] | null>`
- [ ] Absent `range` → unchanged behaviour (`today − DEFAULT_DAYS` … `today`)
- [ ] Given `range` → those exact dates appear as `from`/`to` in the request URL
- [ ] Best-effort contract unchanged: missing key / transport / parse failure → `null`, never throws
- [ ] Gate passes: `npm test`
- [ ] Test count: existing finnhub tests stay green + ≥2 new (explicit range in the URL, default window when omitted) (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T10: Route dual-mode dispatch — cached default, live custom

**What**: `getNews` reads search params and dispatches: cached P1 path, or a live uncached custom query.
**Where**: `src/routes/api/news/$symbol.ts` (+ `src/routes/api/news/$symbol.test.ts`)
**Depends on**: T8, T9
**Reuses**: `cachedFetch` (untouched for default mode), `NewsResponseSchema` (**unchanged**), `withApiErrors`, `normalizeTicker`
**Requirement**: NEWS-12, NEWS-13, NEWS-14

**Tools**: MCP: NONE · Skill: `api-design-principles`

**Done when**:
- [ ] `getNews(symbolParam: string, searchParams?: URLSearchParams)` — the optional arg keeps every existing call site and test valid
- [ ] Route handler passes `new URL(request.url).searchParams`
- [ ] Item mapping extracted to one local `toItems(articles, limit)` used by **both** modes (no drift)
- [ ] `mode: 'default'` → the existing `cachedFetch` block, unchanged
- [ ] `mode: 'custom'` → `fetchCompanyNews(sym, { from, to })`, sliced to `count`, `NewsResponseSchema.parse`d, returned — with **no** `readPayload` and **no** `writePayload` call
- [ ] Custom-mode provider failure → `200 { news: [] }` (no stale-cache fallback)
- [ ] Invalid params → 422 via `ApiError` (message names the offending param)
- [ ] Gate passes: `npm test`
- [ ] Test count: all existing news route tests stay green + ≥6 new (range reaches provider, count cap applied, store untouched in custom mode, cache still served in default mode, provider-null → 200 empty, 422 cases) (no silent deletions)

**Tests**: integration · **Gate**: quick
**Commit**: `feat(news): date-range + count query on /api/news (#79)`

---

### T11: Feature api — `NewsQuery` + query params

**What**: Let the frontend api module send an optional range/count.
**Where**: `src/features/news/api.ts` (+ `src/features/news/api.test.ts`)
**Depends on**: T10
**Reuses**: `getJson`'s existing `params` option (already drops `undefined`)
**Requirement**: NEWS-12 (client side)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `export interface NewsQuery { from?: string; to?: string; count?: number }`
- [ ] `getNews(symbol: string, query?: NewsQuery): Promise<NewsResponse>`
- [ ] `{}` / omitted → request URL has **no** query string (so the cached default feed is hit)
- [ ] Populated query → `from`, `to`, `count` present in the URL
- [ ] Gate passes: `npm test`
- [ ] Test count: ≥3 tests pass (no query, full query, partial query) (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T12: `useNews(symbol, query?)` — composite key

**What**: Refetch when the symbol **or** the query changes.
**Where**: `src/features/news/useNews.ts` (+ `src/features/news/useNews.test.tsx`)
**Depends on**: T11
**Reuses**: `useResource`; the newline-joined composite-key pattern from `src/features/filings/useFilings.ts:6`
**Requirement**: NEWS-12 (client side)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] `useNews(symbol: string, query?: NewsQuery)` encodes `(symbol, from, to, count)` into one key
- [ ] The fetcher is a stable module-level reference that decodes the key (as `useResource` requires)
- [ ] Changing any query field refetches; changing the symbol refetches; stale data is hidden while loading
- [ ] Gate passes: `npm test`
- [ ] Test count: existing `useNews` tests stay green + ≥3 new (query change refetches, symbol change refetches, error surfaced) (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T13: Vendor the shadcn calendar + popover

**What**: Add the two vendored UI primitives the picker needs, and their dependency.
**Where**: `src/components/ui/calendar.tsx`, `src/components/ui/popover.tsx`, `package.json`, `package-lock.json`
**Depends on**: None
**Reuses**: the existing `components.json` shadcn config (new-york, slate, `@/components/ui`); `radix-ui` unified package (already installed — Popover needs no new dep)
**Requirement**: NEWS-11 (enabler)

**Tools**: MCP: NONE · Skill: `vite` (bundle/dep check)

**Done when**:
- [ ] `npx shadcn@latest add calendar popover` run; both files land in `src/components/ui/` **unedited** (CLAUDE.md)
- [ ] `react-day-picker` added to `dependencies`; `package-lock.json` committed in the **same** commit as `package.json` (the #45 branch had to revert a lock-file desync — don't repeat it)
- [ ] `npm run typecheck` and `npm run lint` clean with the new files
- [ ] Gate passes: `npm test`
- [ ] Test count: no new tests (vendored code, covered via T14) — full suite stays green

**Tests**: none (vendored) · **Gate**: quick

---

### T14: `NewsFilters` — range picker + count, Apply-gated

**What**: The collapsed filter block: clamped range picker, count field, Apply/Reset.
**Where**: `src/features/news/NewsFilters.tsx` (+ `src/features/news/NewsFilters.test.tsx`)
**Depends on**: T11, T13
**Reuses**: vendored `Calendar` + `Popover`, `Button`, `Input`, `NewsQuery`
**Requirement**: NEWS-11, NEWS-14 (client side)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] `Calendar` in `mode="range"` inside a `Popover`, `disabled={{ before: today − 365d, after: today }}` — days outside the window are not selectable (NEWS-11)
- [ ] `count` free-text `Input` (`inputMode="numeric"`) with inline errors for `< 1`, non-numeric, and over-cap (over-cap says it will be clamped to 200, not that it's invalid)
- [ ] **Apply-gated**: no fetch on typing or on day-hover — `onApply(draft)` fires only from the Apply button
- [ ] `Reset` emits `{}` (back to the default cached feed)
- [ ] Gate passes: `npm test`
- [ ] Test count: ≥6 tests pass (out-of-window day disabled, in-window day selectable, count `< 1` blocked, non-numeric blocked, Apply emits the draft, Reset emits `{}`) (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T15: `NewsList` — client-side pagination

**What**: Extract the item list into a paginated child owning only the page number.
**Where**: `src/features/news/NewsList.tsx` (+ `src/features/news/NewsList.test.tsx`)
**Depends on**: None (pure presentational; ordered after T14 for review flow)
**Reuses**: the existing `<ul>` markup from `News.tsx` and `formatRelativeTime` verbatim
**Requirement**: NEWS-15, NEWS-16

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] `NewsList({ items, pageSize })` renders exactly `items.slice((page-1)*pageSize, page*pageSize)`
- [ ] `totalPages = max(1, ceil(items.length / pageSize))`; the rendered page is `min(page, totalPages)` — **no `useEffect`** for this clamp
- [ ] Prev disabled on page 1, next disabled on the last page; "Page X of Y" reflects state
- [ ] Fewer items than requested → fewer pages, no padding, no warning (NEWS-16)
- [ ] Paging fires **no** network call (assert the api module is never called)
- [ ] Gate passes: `npm test`
- [ ] Test count: ≥6 tests pass (slice per page, prev/next bounds, page label, clamp on size growth, fewer-than-count, no refetch on page change) (no silent deletions)

**Tests**: unit · **Gate**: quick

---

### T16: `News` panel shell + dashboard wiring

**What**: Disclosure-toggled lazy filters, persistent page size, keyed list; lift the query into `-Home`.
**Where**: `src/features/news/News.tsx`, `src/routes/-Home.tsx` (+ `News.test.tsx`, `-Home.test.tsx`)
**Depends on**: T12, T14, T15
**Reuses**: `SegmentedControl` for 5/10/15/20; the `React.lazy` + `Suspense` pattern from `src/features/price/PriceHistory.tsx`; the `useFilings` state-lifting precedent in `-Home.tsx`
**Requirement**: NEWS-11…NEWS-16 (integration)

**Tools**: MCP: NONE · Skill: `vercel-react-best-practices`

**Done when**:
- [ ] "Browse" disclosure button with `aria-expanded` mounts `NewsFilters` via `React.lazy` + `Suspense` — verify with `npm run build` that `react-day-picker` is **not** in the initial chunk
- [ ] `News` owns `pageSize` (default **10**) through `SegmentedControl`; it persists across query changes
- [ ] `<NewsList key={queryKey} .../>` where `queryKey` encodes symbol + query, so a new query starts at page 1
- [ ] P1 states unchanged: loading, error, and the empty message still render as before
- [ ] `-Home.tsx` holds `newsQuery` state, feeds `useNews(ticker, newsQuery)` and `<News query onQueryChange />`
- [ ] Gate passes: `npm test`
- [ ] Test count: existing `News.test.tsx` + `-Home.test.tsx` stay green + ≥5 new (disclosure toggle, page-size change, size persists across query change, page resets on query change, query change propagates to the hook) (no silent deletions)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(news): browse news by date range with paging (#79)`

---

### T17: Range-aware mocks + e2e browsing spec

**What**: Make the mock provider honour `from`/`to` and return enough items to page, then cover the flow in Playwright.
**Where**: `src/server/mock-data/finnhub.ts`, `e2e/news.spec.ts` (new), `e2e/README.md`
**Depends on**: T16
**Reuses**: `e2e/helpers.ts`; the structure-only assertion style of `filings.spec.ts`
**Requirement**: NEWS-11…NEWS-16 (end-to-end)

**Tools**: MCP: NONE · Skill: `playwright-cli`

**Done when**:
- [ ] `mockHttpGetJson` reads `from`/`to` from the URL and returns articles **inside** that window, ≈12 of them, so multiple pages exist
- [ ] The default (no-param) mock feed keeps its current shape so existing e2e specs stay green
- [ ] `e2e/news.spec.ts` asserts **structure and behaviour only** (never a headline or count of a specific article, per `CLAUDE.md`): panel present → open Browse → apply a range → page next/prev → change page size
- [ ] `e2e/README.md` notes the news fixtures are range-aware
- [ ] Build gate passes: `npm run lint && npm run typecheck && npm test && npm run test:e2e`
- [ ] Test count: full Vitest + Playwright suites green (no silent deletions)

**Tests**: e2e · **Gate**: build
**Commit**: `test(news): range-aware mocks + e2e browsing coverage (#79)`

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3

Phase 1:  T8 ──→ T9 ──→ T10
Phase 2:  T11 ─→ T12 ─→ T13 ─→ T14 ─→ T15
Phase 3:  T16 ─→ T17
```

Strictly sequential; one task at a time, in order.

**Batch packing:** 10 tasks → more than one ~7-task batch → the skill's sub-agent **offer**
applies (offer-then-confirm; never auto-spawn). Whole-phase packing gives
**Batch 1 = Phase 1 (T8–T10)**, **Batch 2 = Phase 2 (T11–T15)**, **Batch 3 = Phase 3 (T16–T17)**.
A fresh Verifier runs automatically after T17 either way.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T8: query parser | 1 pure module + tests | ✅ Granular |
| T9: provider range | 1 function signature + tests | ✅ Granular |
| T10: route dispatch | 1 route + tests | ✅ Granular |
| T11: feature api | 1 module | ✅ Granular |
| T12: hook | 1 hook | ✅ Granular |
| T13: vendor UI | 2 vendored files + 1 dep | ✅ Granular (no hand-written logic) |
| T14: filters | 1 component | ✅ Granular |
| T15: list | 1 component | ✅ Granular |
| T16: panel + wiring | 1 component + 1 wiring file (cohesive: the panel is useless unwired) | ✅ Granular |
| T17: mocks + e2e | 1 fixture + 1 spec (cohesive: the spec needs the fixture) | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T8 | None | (phase start) | ✅ Match |
| T9 | None | T8 → T9 (order only, no data dep) | ✅ Match (order only) |
| T10 | T8, T9 | T9 → T10 | ✅ Match |
| T11 | T10 | (phase start, after Phase 1) | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | None | T12 → T13 (order only) | ✅ Match (order only) |
| T14 | T11, T13 | T13 → T14 | ✅ Match |
| T15 | None | T14 → T15 (order only) | ✅ Match (order only) |
| T16 | T12, T14, T15 | T15 → T16 | ✅ Match (all earlier in-flight) |
| T17 | T16 | T16 → T17 | ✅ Match |

All dependencies point backwards. No cross-phase forward references.

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T8 | Query parser | unit | unit | ✅ OK |
| T9 | Provider | unit | unit | ✅ OK |
| T10 | Route | integration | integration | ✅ OK |
| T11 | Feature api | unit | unit | ✅ OK |
| T12 | Hook | unit | unit | ✅ OK |
| T13 | Vendored shadcn | none | none | ✅ OK (covered via T14) |
| T14 | Filters | unit | unit | ✅ OK |
| T15 | List | unit | unit | ✅ OK |
| T16 | Panel + wiring | unit | unit | ✅ OK |
| T17 | E2E | e2e | e2e | ✅ OK |

All layers with a required test type include their tests in the same task. No deferral.

---

## Requirement Coverage (P2)

| Requirement | Tasks | Covered |
| ----------- | ----- | ------- |
| NEWS-11 — picker clamped to `[today − 1yr, today]`, out-of-window disabled | T8 (server clamp), T13, T14, T17 | ✅ |
| NEWS-12 — range + count → newest-first, ≤ count | T9, T10, T11, T12, T17 | ✅ |
| NEWS-13 — custom queries bypass the cache; cache serves only the default feed | T8, T10 | ✅ |
| NEWS-14 — count positive int, soft-capped 200 (over→clamp, `<1`→reject) | T8, T10, T14 | ✅ |
| NEWS-15 — client-side pagination, size 5/10/15/20 (default 10), no extra provider calls | T15, T16, T17 | ✅ |
| NEWS-16 — fewer results than count shows what exists | T15, T17 | ✅ |

6 P2 requirements, 6 mapped, 0 unmapped.
