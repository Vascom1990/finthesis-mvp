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
