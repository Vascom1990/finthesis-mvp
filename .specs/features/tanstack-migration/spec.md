# TanStack Start Migration Specification

> Migrate finthesis-mvp from a **two-part app** (Python/FastAPI backend + React/Vite frontend)
> to a **single TanStack Start full-TypeScript app** at the repo root, deployed as a long-lived
> Node process. Grounded in `docs/migration-estimate.md` (§0–§8) and the live codebase.

## Problem Statement

The app is split across two stacks — a FastAPI/Python backend (~1,650 LOC prod + ~1,400 LOC pytest)
and a React 19/Vite frontend — which means two languages, two repos-worth of tooling, two deploys,
a CORS boundary, and no shared types across the wire. Consolidating into one TanStack Start app in
TypeScript removes the language split and the CORS/axios plumbing, gives one same-origin deploy, and
enables shared request/response types — **without losing any current behavior or endpoint contract.**

## Goals

- [ ] **Behavioral parity (primary):** every one of the **10 HTTP endpoints** returns JSON that is
      byte-for-byte shape-equivalent and value-equivalent to today's Python API, for equal inputs and
      equal upstream data (verified by ported tests + a live parity diff against the `pre-migration` tag).
- [ ] **Single consolidated app:** one Vite + TanStack Start project at the repo root; `frontend/` and
      `backend/` removed by cutover; no CORS, no axios base-URL plumbing (same-origin `/api/...`).
- [ ] **Keep the toolchain that carries over:** Vite, Tailwind v4, shadcn/ui, Recharts, `React.lazy`
      chart splitting, Vitest, and the Playwright e2e suite all survive the move.
- [ ] **Working scheduled ingestion:** the APScheduler job ports 1:1 to `node-cron` started once from a
      Nitro startup plugin, gated by `INGEST_ENABLED`, single-instance.
- [ ] **Deployable:** Nitro Node build runs as a long-lived process (Render/Railway/Fly) with a pooled
      Neon connection and a health check.

## Out of Scope

Explicitly excluded to prevent scope creep. Documented, not forgotten.

| Feature | Reason |
| ------- | ------ |
| Server-function (typed RPC) simplification | Estimate Phase 5, explicitly "optional, later"; REST routes are kept for parity + e2e. Endpoint-by-endpoint swap is a follow-up. |
| Adopting paid providers (Twelve Data / Finnhub-for-quotes / CoinGecko #43) | Provider swap is a separate decision; migration preserves `yahoo-finance2` + SEC EDGAR + Finnhub-news parity only. Keys stay scaffolded in config. |
| OpenAPI `/docs` regeneration | FastAPI's free `/docs` is lost; regenerating from zod (`zod-openapi`) is deferred unless the docs are actually consumed (est. §7.6). |
| New product features / UI redesign | This is a like-for-like port. No new panels, endpoints, or visual changes. |
| Horizontal scaling / leader-lock for the scheduler | Single-instance pin is sufficient at MVP volume (est. §7.4); multi-replica coordination is a later concern. |
| Sentiment-cache retention/GC | The unbounded per-accession sentiment cache ports as-is (est. §7); a GC policy is a pre-existing future concern, not introduced here. |
| Actual production deploy / DNS cutover execution | Spec covers making the app deploy-ready and documenting the cutover; pulling the trigger on real infra is an operational step outside the code deliverable. |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here — nothing left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Session scope | **Full spec + design + phased tasks; no implementation this session** | User selected "full spec only, no code"; produces an execution-ready plan reviewed before any code. | **y** |
| Repo layout | **Root replace**: TanStack Start at repo root; cut a **`pre-migration` git tag** as parity reference; remove old `frontend/`+`backend/` progressively (backend last, after Phase 4 sign-off) | User confirmed. Git tag preserves the Python API for live parity diffs without keeping it in-tree. | **y** |
| Framework | **TanStack Start** (Vite + Nitro + TanStack Router), Nitro **Node** preset | User confirmed over the React Router v7 / NestJS fallbacks; matches est. §0. | **y** |
| Endpoint/provider inventory | **10 endpoints, 3 providers** (yfinance, SEC EDGAR, **Finnhub news**) | The estimate (§1) predates the news feature (#38, merged). News/Finnhub is in scope for parity — see Story P1-NEWS. | **y** |
| Parity definition | Shape + value equivalence for equal inputs/upstream data; **field order and JSON key names identical**; floating-point values equal within representation (no re-rounding beyond what Python did) | "Parity" is the whole point of a migration; must be testable. Live-data values will differ over time, so the live diff asserts **shape/keys/types**, ported unit tests assert **exact values** against fixtures. | **y** |
| ORM | **Drizzle ORM** over a pooled `pg` client | Est. §4; matches the single normalized table + race-safe upsert. | **y** |
| Provider libs | **`yahoo-finance2`** (Node 22+), native **`fetch`** + **`cheerio`** for EDGAR, `fetch` for Finnhub | Est. §3.1/§4; near drop-in, `pandas` disappears. | **y** |
| Env validation | **zod-validated** env module replacing `config.py` (`python-dotenv`) | Est. §4; single source, fails fast at boot like the current `_load_settings`. | **y** |
| Test framework | **Vitest** for all ported unit/integration suites (mock `yahoo-finance2` + `fetch`); Playwright e2e re-pointed at same-origin | Est. §5b/§5c; Vitest already in the frontend. | **y** |
| DB parity in tests | Ported tests use an **in-memory / disposable Postgres-compatible** target the same way pytest uses SQLite-compat today | Current `conftest.py` runs tests without a real Neon DB; the TS suite must keep tests hermetic. Exact test-DB mechanism chosen at Design (pglite / testcontainers / sqlite-via-drizzle). | **n → Design** |
| Node runtime | **Node 22+** (required by `yahoo-finance2`) | Est. §7.2. | **y** |

**Open questions:** one deferred to Design — the hermetic test-DB mechanism for Drizzle (`pglite`
vs testcontainers vs sqlite dialect). It affects only test infrastructure, not any requirement's
outcome, so it is safe to resolve at Design. All others resolved above.

---

## User Stories

Priorities map to the estimate's phased plan (§6). **P1 = MVP** = a shippable, parity-passing
consolidated app. Stories are grouped by migration area; each is independently testable.

### P1-SCAF: Scaffold the consolidated app ⭐ MVP

**User Story**: As a developer, I want a TanStack Start app at the repo root with the server layout,
Drizzle+Neon, zod env, and CI, so that every later port has a home and a green pipeline.

**Why P1**: Nothing can be ported without the skeleton; it's Phase 0 and blocks all other stories.

**Acceptance Criteria**:
1. WHEN the repo is checked out fresh and dependencies installed THEN the TanStack Start dev server
   SHALL boot and serve an empty app shell at the root route without error.
2. WHEN `npm run build` runs THEN it SHALL produce a Nitro **Node**-preset server bundle that starts
   as a long-lived process and answers a `/health` (or equivalent) check with 200.
3. WHEN the server boots with a valid `DATABASE_URL` THEN it SHALL create/verify the `cached_payloads`
   table (single normalized table: `symbol, source, as_of, payload_type, data`) via Drizzle, with the
   unique constraint on `(symbol, payload_type)`.
4. WHEN a required env var (`DATABASE_URL`) is missing THEN the app SHALL fail fast at boot with a clear
   error, mirroring today's `config.py` behavior — not start in a half-configured state.
5. WHEN CI runs THEN it SHALL execute typecheck, lint, and the (initially minimal) test suite and gate on them.

**Independent Test**: Fresh clone → install → `dev` serves shell; `build` → start → `/health` 200;
boot with no `DATABASE_URL` → fails fast.

---

### P1-EDGAR: SEC EDGAR provider ported test-first ⭐ MVP

**User Story**: As a user, I want financial statements, filings, and filing sentiment for US-listed
symbols, so that the statements/filings/sentiment panels keep working — with the subtle XBRL period
classification preserved exactly.

**Why P1**: The single largest source of estimate variance (est. §7.3 — ~400 LOC of duration-vs-instant,
10-K/10-Q span heuristics, restatement ordering). Ported **test-first** against existing
`test_sec_edgar` fixtures to lock behavioral parity before anything depends on it (est. Phase 1).

**Acceptance Criteria**:
1. WHEN the existing `test_sec_edgar` fixtures are replayed through the TS EDGAR module THEN
   `lookup_cik`, `fetch_statements`, `fetch_filings`, and `fetch_filing_text` SHALL produce results
   equivalent to the Python module for the same fixture inputs (period classification, annual vs
   quarterly bucketing, most-recent-first ordering, unit labels all identical).
2. WHEN `fetch_statements` normalizes XBRL companyfacts THEN each `StatementTable` SHALL split into
   `annual` and `quarterly` sections with `periods` most-recent-first and `line_items` mapping
   `label/concept/unit/values{periodEnd→value}`, matching the Python normalization.
3. WHEN a symbol is not found in SEC EDGAR (no CIK) THEN the module SHALL signal "unsupported" such that
   the route returns 404 with the US-listed-only message (not a 500).
4. WHEN EDGAR is unreachable or returns nothing usable THEN `fetch_*` SHALL return the "no data" sentinel
   (None-equivalent) so the route can serve a stale cache or 404 — never throw a 500.
5. WHEN filing HTML is fetched for sentiment THEN it SHALL be stripped to text via `cheerio` equivalently
   to BeautifulSoup, and a document-less (index-folder, trailing-slash) URL SHALL be refused.

**Independent Test**: Run the ported EDGAR Vitest suite against the copied fixtures; all assert equal
outputs to the Python suite's expected values.

---

### P1-CORE: Framework-agnostic core (config, db/store, sentiment) ⭐ MVP

**User Story**: As a developer, I want config, the normalized store, and the LM sentiment scorer ported
as plain TS modules, so that the providers and routes have their shared foundation.

**Why P1**: `store`, `sentiment`, and `config` back every endpoint; Phase 2 core.

**Acceptance Criteria**:
1. WHEN `write_payload` is called concurrently for the same `(symbol, payload_type)` THEN exactly one row
   SHALL exist afterward with the last write's data — the race-safe upsert (insert → on-conflict-update)
   behavior of `store.py` is preserved.
2. WHEN `read_payload(symbol, payload_type)` finds no row THEN it SHALL return the absent sentinel, and
   when it finds one it SHALL return `{symbol, source, as_of, payload_type, data}` with `as_of` as an
   aware UTC timestamp.
3. WHEN `score_text` scores a document THEN it SHALL load the **verbatim-copied** `data/lm/*.txt` word
   lists and produce `{score, positive, negative, uncertainty, total_words}` equal to `sentiment.py`
   for the same input text (score = net polarity in [-1, 1]).
4. WHEN the env module loads THEN it SHALL expose the same settings surface as `config.py`
   (`database_url`, `cors_origins`, optional provider keys, `sec_edgar_user_agent`, `ingest_enabled`,
   `ingest_interval_minutes`, `tracked_tickers`) with the same defaults and the same fail-fast on a
   missing `DATABASE_URL`; `INGEST_INTERVAL_MINUTES` non-numeric/<1 SHALL error at boot.
5. WHEN a cached payload predates a schema change and cannot rehydrate into the current response shape
   THEN the read path SHALL treat it as a miss (log + refetch), preserving `_rehydrate`'s behavior.

**Independent Test**: Ported store/sentiment/config Vitest suites pass against copied fixtures + word lists.

---

### P1-YF: Yahoo Finance provider (`yahoo-finance2`) ⭐ MVP

**User Story**: As a user, I want price, history, search, overview, and dividends to keep working, so the
five Yahoo-backed panels are unchanged.

**Why P1**: Backs 6 of the 10 endpoints; Phase 2.

**Acceptance Criteria**:
1. WHEN `fetch_latest_price(symbol)` is called THEN it SHALL return the latest close as a number, or the
   absent sentinel when Yahoo has no data (→ route 404), matching `yfinance_client`.
2. WHEN `fetch_price_history(symbol, period)` is called with any of the 7 period tokens
   (`1D,1W,1M,6M,1Y,YTD,MAX`) THEN it SHALL return OHLC candles mapped to
   `{time(ISO), value(=close), open, high, low, close, volume}`, or empty (→ route 404).
3. WHEN `search_symbols(q)` is called THEN it SHALL return `{symbol, name, exchange, type}` suggestions,
   and on upstream failure SHALL be swallowed at the route into `200 []` (best-effort autocomplete).
4. WHEN `fetch_overview(symbol)` is called THEN it SHALL return
   `{name, exchange, sector, currency, price, change, change_percent, day_low, day_high}` (nullable
   fields as today), or the absent sentinel (→ route 404).
5. WHEN `fetch_dividends(symbol)` is called THEN it SHALL return `(ex_date, amount)` events oldest-first;
   an empty result is normal (→ route `200 {dividends: []}`, never 404).
6. WHEN `yahoo-finance2` replaces yfinance THEN **no `pandas`-equivalent** remains — plain objects only.

**Independent Test**: Ported `test_yfinance_client` + `test_providers` suites pass with `yahoo-finance2` mocked.

---

### P1-NEWS: Finnhub company-news provider ⭐ MVP

**User Story**: As a user, I want the company-news panel to keep working, so recent headlines still appear.
(This endpoint postdates the estimate; included for full parity.)

**Why P1**: 1 of the 10 endpoints; must not regress. Follows the `providers/` best-effort contract (AD-006).

**Acceptance Criteria**:
1. WHEN `fetch_company_news(symbol)` is called with a configured `FINNHUB_API_KEY` THEN it SHALL return
   articles mapped to `{headline, source, url, datetime(ISO-8601 UTC, "Z" suffix)}`, newest-first.
2. WHEN `FINNHUB_API_KEY` is unset or the provider fails THEN it SHALL return the absent sentinel (None-
   equivalent), and the route SHALL serve a stale cache if present else `200 {news: []}` — never a 500.
3. WHEN the route caches news THEN it SHALL cache-aside with a **30-minute TTL** and return the newest
   **20** items; a failed fetch (sentinel) SHALL NOT overwrite an existing good cache.

**Independent Test**: Ported `test_finnhub_client` + news-route Vitest suite pass with `fetch` mocked,
including the keyless-degrades-to-empty path.

---

### P1-API: The 10 REST API routes (parity surface) ⭐ MVP

**User Story**: As the frontend and the Playwright e2e suite, I want the exact same `/api/...` REST
contract, so the response shapes and e2e transfer 1:1.

**Why P1**: The parity contract itself; Phase 2. Keeping REST (not server functions) is the low-risk choice (est. §2.2).

**Acceptance Criteria** (each route preserves method, path, params, status codes, and JSON shape):
1. WHEN `GET /api/price/{ticker}` THEN → `{ticker, price}`; unknown → **404** `{detail}`.
2. WHEN `POST /api/price/{ticker}/snapshot` THEN it SHALL write a `price` payload and return
   `{ticker, price, price_date(=persisted as_of date), status}`; unknown → **404**.
3. WHEN `GET /api/history/{ticker}?period=` THEN → `{ticker, period, history[]}`; default period `1M`;
   invalid period token → **422** (validation), no data → **404**.
4. WHEN `GET /api/search?q=` THEN → `[{symbol,name,exchange,type}]`; upstream failure → **200 `[]`**.
5. WHEN `GET /api/overview/{symbol}` THEN → the OverviewResponse shape; unknown → **404**.
6. WHEN `GET /api/dividends/{symbol}` THEN → `{symbol, dividends[]}` oldest-first; empty/unknown → **200 `{dividends: []}`**.
7. WHEN `GET /api/statements/{symbol}` THEN → income/balance/cash_flow tables (cache-aside, **24h TTL**,
   stale-on-failure); non-US → **404** US-only message.
8. WHEN `GET /api/filings/{symbol}?forms=` THEN → `{symbol, cik, filings[]}` most-recent-first, cache-aside
   **6h TTL**; `forms` CSV filters the cached set (amendments `X/A` match base `X`); capped at **50**; non-US → **404**.
9. WHEN `GET /api/news/{symbol}` THEN → `{symbol, news[]}` newest-first (**30min TTL**, cap **20**, stale-on-failure); empty → **200**.
10. WHEN `GET /api/filings/{symbol}/sentiment/{accession}` THEN → SentimentResponse, cached per-accession
    with **no TTL**; malformed accession → **404**; non-US → **404**; filing not found → **404**;
    document-less (trailing-slash) URL → **404**; filing text unfetchable → **502**.
11. WHEN any Yahoo/EDGAR/Finnhub-backed route hits an upstream failure THEN it SHALL degrade exactly as
    the Python route does (404 / stale-cache / empty), never surfacing an uncaught 500.

**Independent Test**: Ported `test_api` Vitest suite (providers + store mocked) asserts each route's
status + JSON for happy path, unknown symbol, and upstream-failure cases.

---

### P1-INGEST: Scheduled ingestion (node-cron) ⭐ MVP

**User Story**: As an operator, I want the ingestion batch to run on a timer when enabled, so cached data
refreshes without user traffic — a 1:1 port of the APScheduler job.

**Why P1**: Part of Phase 2; a stated goal (working scheduler).

**Acceptance Criteria**:
1. WHEN the server boots with `INGEST_ENABLED=false` (default) THEN no scheduler SHALL start (dev/tests
   never hit providers on a timer).
2. WHEN `INGEST_ENABLED=true` THEN a **`node-cron`** job SHALL start once from a Nitro startup plugin,
   running every `INGEST_INTERVAL_MINUTES` (default 60) over `TRACKED_TICKERS`, and SHALL run in exactly
   one instance.
3. WHEN the ingestion job runs THEN it SHALL perform the same per-source work the Python `ingestion.py`
   job does, writing through the same `store` upsert.
4. WHEN the server shuts down THEN the scheduler SHALL stop cleanly.

**Independent Test**: Ported `test_ingestion` Vitest suite asserts the job wiring, the enabled/disabled
gate, and the per-source write calls (providers + store mocked).

---

### P1-FE: Frontend consolidation into TanStack Router ⭐ MVP

**User Story**: As a user, I want the exact same UI, so the dashboard looks and behaves identically after
the move — now served same-origin from one app.

**Why P1**: Phase 3; the app isn't consolidated until the SPA lives inside TanStack Start.

**Acceptance Criteria**:
1. WHEN the React 19 SPA is moved into TanStack Router file-based routes THEN all 7 feature panels
   (overview, prices, search, dividends, statements, filings, news) SHALL render and function unchanged.
2. WHEN the frontend calls the API THEN it SHALL hit **same-origin `/api/...`** (no CORS, no axios base
   URL); `lib/http.ts` error mapping SHALL be preserved.
3. WHEN charts render THEN Recharts SHALL remain **lazy-loaded** (`React.lazy`/Suspense or route-level
   splitting) so it stays out of the initial bundle.
4. WHEN Tailwind v4 / shadcn / the CSS-variable palette are used THEN they SHALL carry over unchanged
   (no parallel JS palette introduced); `@/` alias preserved.
5. WHEN the Vitest suite runs THEN the ported frontend component/hook tests SHALL pass in jsdom.

**Independent Test**: `npm run dev` → dashboard renders every panel; network calls go to same-origin
`/api/...`; `npm test` green; initial bundle excludes Recharts.

---

### P1-DEPLOY: Integration, parity sign-off, deploy-ready ⭐ MVP

**User Story**: As an operator, I want the consolidated app proven at parity and packaged to deploy, so
we can cut over from the Python API with confidence.

**Why P1**: Phase 4; "deployable" and "parity" are stated goals.

**Acceptance Criteria**:
1. WHEN the TS `/api/...` responses are diffed against the live Python API run from the `pre-migration`
   tag (same symbols, same time) THEN they SHALL match in **shape, key names, key order, and types** for
   every endpoint (values may differ with live data by definition).
2. WHEN the Playwright e2e suite is re-pointed at the consolidated app THEN it SHALL pass (asserting
   structure/behavior, never market values, per the e2e README).
3. WHEN the app connects to Neon THEN it SHALL use a **pooled** connection suited to a long-lived process.
4. WHEN the Nitro Node build is containerized/deployed THEN a health check SHALL pass and the
   single-instance scheduler SHALL be verified to run in exactly one process.
5. WHEN parity is signed off THEN `frontend/` and `backend/` SHALL be removed (backend last), leaving one
   app at the root, with the `pre-migration` tag retained as the historical reference.

**Independent Test**: Parity diff script reports zero shape diffs across 10 endpoints; e2e green; build →
container starts → health 200.

---

### P2-DOCS: OpenAPI regeneration from zod (optional)

**User Story**: As an API consumer, I want `/docs` back, generated from the zod schemas.

**Why P2**: FastAPI's free `/docs` is lost (est. §7.6); only worth ~0.5d **if** the docs are used. Not MVP.

**Acceptance Criteria**:
1. WHEN zod schemas define the route I/O THEN an OpenAPI spec SHALL be generated (`zod-openapi` /
   `@asteasolutions/zod-to-openapi`) and served at a docs route.

---

### P3-RPC: Server-function simplification (future)

**User Story**: As a developer, I want internal calls to use typed server functions instead of axios, to
delete boundary zod and CORS-era plumbing.

**Why P3**: Est. Phase 5, explicitly later; REST routes stay for external/e2e consumers.

**Acceptance Criteria**:
1. WHEN an endpoint is migrated to a server function THEN its REST route MAY remain for e2e/external
   consumers while the frontend calls the typed RPC directly.

---

## Edge Cases

- WHEN two requests populate the same cache key concurrently THEN the race-safe upsert SHALL leave one row (P1-CORE-1).
- WHEN a cached payload's shape predates a model change THEN read treats it as a miss and refetches (P1-CORE-5).
- WHEN an upstream provider (Yahoo/EDGAR/Finnhub) is down THEN routes degrade to 404 / stale-cache / empty per endpoint — never 500 (P1-API-11).
- WHEN `period` is an unknown token THEN the history route returns 422 (enum validation), not 404 (P1-API-3).
- WHEN an accession number is malformed THEN sentiment returns 404 before any DB/network work (P1-API-10).
- WHEN a filing has no scorable document (index-folder URL) THEN sentiment returns 404, not a meaningless score (P1-API-10, P1-EDGAR-5).
- WHEN filing text is unfetchable (network) after a valid filing is resolved THEN sentiment returns **502** (distinct from the 404s) (P1-API-10).
- WHEN `INGEST_ENABLED` is false THEN no timer runs even in production (P1-INGEST-1).
- WHEN a naive `as_of` timestamp is read (test DB) THEN freshness comparison coerces it to UTC (P1-CORE-2).

---

## Requirement Traceability

| Requirement ID | Story | Phase (est. §6) | Status |
| -------------- | ----- | --------------- | ------ |
| SCAF-01..05 | P1-SCAF | Phase 0 | Pending |
| EDGAR-01..05 | P1-EDGAR | Phase 1 | Pending |
| CORE-01..05 | P1-CORE | Phase 2 | Pending |
| YF-01..06 | P1-YF | Phase 2 | Pending |
| NEWS-01..03 | P1-NEWS | Phase 2 | Pending |
| API-01..11 | P1-API | Phase 2 | Pending |
| INGEST-01..04 | P1-INGEST | Phase 2 | Pending |
| FE-01..05 | P1-FE | Phase 3 | Pending |
| DEPLOY-01..05 | P1-DEPLOY | Phase 4 | Pending |
| DOCS-01 | P2-DOCS | (opt.) | Pending |
| RPC-01 | P3-RPC | Phase 5 | Pending |

**ID format:** `[CATEGORY]-[NUMBER]`. **Status:** Pending → In Design → In Tasks → Implementing → Verified.

**Coverage:** 41 P1 ACs across 9 P1 stories; 2 deferred (P2/P3). All P1 ACs map to Phases 0–4 and to a
ported test suite. Full task mapping produced in `tasks.md`.

---

## Success Criteria

- [ ] All 10 endpoints pass their ported Vitest suites (exact values against copied fixtures).
- [ ] Live parity diff reports **zero** shape/key/type differences across all 10 endpoints vs the `pre-migration` Python API.
- [ ] Playwright e2e passes against the consolidated app.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` all green in CI.
- [ ] Nitro Node build starts as a long-lived process, health check 200, scheduler runs single-instance when enabled.
- [ ] `frontend/` and `backend/` removed; one TanStack Start app at the repo root; `pre-migration` tag retained.
- [ ] No `pandas`-equivalent, no CORS, no axios base-URL plumbing remain.
