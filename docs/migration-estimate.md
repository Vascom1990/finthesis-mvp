# Migration Guide — Python/FastAPI backend → TanStack Start (full-TypeScript app)

_Prepared 2026-07-23. Effort is in **ideal engineering days** for one mid/senior full-stack TS dev,
plus a $ range with the rate assumption stated. Rate-independent day counts are the primary number._

---

## 0. Decision

**Chosen path: consolidate the app into a single [TanStack Start](https://tanstack.com/start) project,
deployed as a long-lived Node server (Nitro Node preset).**

Why this one, in a sentence: it's the only option that satisfies **all** of the stated goals at once —
_full-TypeScript app, one repo / one deploy, **keep the existing Vite toolchain**, and a working
scheduled-ingestion job_ — while sharing the same ~14-day backend-logic port every other option needs.

| Decision | Choice | Rationale |
|---|---|---|
| Framework | **TanStack Start** (Vite + Nitro + TanStack Router) | Keeps Vite/Tailwind v4/shadcn; full-stack React 19; server functions **and** API routes |
| Topology | **One consolidated app** (front + back) | Same-origin (no CORS), one deploy, shared types |
| Deployment | **Nitro Node preset → long-lived process** (Render / Railway / Fly) | Scheduler, DB pool, and in-process caches all **port 1:1** from Python; no serverless re-architecture |
| Data provider | **`yahoo-finance2`** (+ SEC EDGAR via `fetch`) | TS-native drop-in for yfinance; `pandas` disappears |
| Backend surface | **Keep REST API routes** first; server functions optional later | Preserves the `/api/...` contract + existing Playwright e2e; RPC simplification can follow |

**Effort: ~26 ideal days → ~31 with buffer (~6–6.5 weeks) → ~$10k–25k.**

The full research behind each choice is in **§3 (Alternatives considered)**. The rest of the document
is the migration plan for the chosen path.

---

## 1. What we're migrating

The current backend is **~1,650 LOC of production Python** (+ ~1,400 LOC of pytest) exposing
**9 HTTP endpoints** over two data providers, a normalized Postgres cache, self-computed filing
sentiment, and a scheduled ingestion job.

| Endpoint | Source | Notes |
|---|---|---|
| `GET /api/price/{ticker}` | yfinance | latest close, read-only |
| `POST /api/price/{ticker}/snapshot` | yfinance | caches price (DB write) |
| `GET /api/history/{ticker}` | yfinance | OHLC candles, 7 period tokens |
| `GET /api/search` | yfinance | symbol autocomplete, best-effort |
| `GET /api/overview/{symbol}` | yfinance | quote + company profile |
| `GET /api/dividends/{symbol}` | yfinance | ex-date/amount events |
| `GET /api/statements/{symbol}` | SEC EDGAR | **XBRL normalization** (income/balance/cash-flow, annual+quarterly) |
| `GET /api/filings/{symbol}` | SEC EDGAR | recent filings list |
| `GET /api/filings/{symbol}/sentiment/{accession}` | SEC EDGAR + LM | fetch doc, strip HTML, score |

Supporting modules: `config.py`, `db.py` + `store.py` (normalized cache-aside store with race-safe
upsert), `sentiment.py` (Loughran-McDonald), `ingestion.py` (APScheduler). The frontend is already
**React 19 + Vite + TypeScript** (Tailwind v4, shadcn/ui, Recharts, axios) — it survives the move
largely intact (see §5c).

---

## 2. Target architecture on TanStack Start

```
finthesis/                      ← one Vite + TanStack Start app, one deploy
├─ src/routes/                  ← file-based routing (TanStack Router)
│  ├─ index.tsx ...             ← the existing React 19 UI (moved in, ~unchanged)
│  └─ api/                      ← REST API routes: /api/price, /api/history, /api/statements, …
│                                 (preserves the current contract + Playwright e2e)
├─ src/server/                  ← the ported backend (framework-agnostic TS)
│  ├─ providers/
│  │  ├─ yahooFinance.ts        ← yfinance_client → yahoo-finance2
│  │  └─ secEdgar.ts            ← sec_edgar → fetch + cheerio + XBRL normalization
│  ├─ store.ts                  ← store.py → Drizzle upsert (race-safe)
│  ├─ sentiment.ts              ← sentiment.py + data/lm/*.txt (copied verbatim)
│  ├─ db.ts                     ← Drizzle client (pooled pg) + schema
│  ├─ config.ts                 ← config.py → zod-validated env
│  └─ ingestion.ts              ← APScheduler → node-cron (started once, single instance)
└─ nitro plugin                 ← starts the ingestion cron on server boot (Node output only)
```

**Key architectural facts:**

1. **The ~14-day backend core is framework-agnostic.** `providers/`, `store`, `sentiment`, and the
   heavy EDGAR XBRL normalization are plain TypeScript modules — they'd be identical under NestJS,
   Next, or TanStack Start. TanStack Start only changes the thin glue (how routes call them) and
   lets the frontend keep Vite.

2. **REST API routes first, server functions optional.** TanStack Start supports both. We keep the
   existing `/api/...` REST routes so the response shapes and the Playwright e2e transfer 1:1
   (lowest-risk parity). TanStack's **server functions** (typed RPC, no axios/CORS) are a later
   simplification we can adopt endpoint-by-endpoint — not required for the migration.

3. **Long-lived Node deploy keeps the scheduler simple.** Nitro (TanStack Start's server engine)
   emits a **Node server**; ingestion runs as `node-cron` started once from a Nitro startup plugin,
   pinned to a single instance — a **1:1 port** of the APScheduler setup, not a re-architecture.

4. **Same-origin.** Front and back share an origin, so `CORS_ORIGINS` and the `axios` base-URL
   plumbing go away; the SPA calls `/api/...` (or server functions) directly.

---

## 3. Alternatives considered (research record)

This section documents everything evaluated before choosing TanStack Start, so the decision is
auditable and revisitable.

### 3.1 Data provider (replacing yfinance)

| Option | Verdict |
|---|---|
| **`yahoo-finance2` (v4)** ✅ | **Chosen.** TS-native, actively maintained; covers all six yfinance endpoints (`quote`, `chart`, `search`, `quoteSummary`). Node 22+, server-side only (fine here). **Unofficial** — same fragility as today's yfinance, so _no net-new risk_. `pandas` disappears (its only use was inside the yfinance client). |
| Paid APIs — **Twelve Data / Finnhub** | Deferred. Keys are already scaffolded in `config.py`. More reliable than the unofficial Yahoo scraper; worth adopting if Yahoo flakiness becomes a problem, but not needed for parity. |
| **SEC EDGAR** (unchanged source) | Pure REST JSON, no auth/keys — native **`fetch`** replaces `requests`; **`cheerio`** replaces BeautifulSoup for stripping filing HTML. A ready-made `edgar-ts` lib exists but isn't needed. |
| **Loughran-McDonald sentiment** | Pure logic — port `sentiment.py` directly and copy the `data/lm/*.txt` word lists verbatim. |

### 3.2 Backend framework (dedicated backend, keep the SPA separate)

| Option | Why not chosen |
|---|---|
| **NestJS** | Closest structural analog to FastAPI (services/controllers/DI, `@nestjs/schedule`, `@nestjs/swagger`, first-class Drizzle) and the _cleanest, lowest-risk_ port. Rejected only because it's a **separate backend** — two repos/deploys and the SPA stays on its own Vite build, which doesn't reach the "one full-TS app" goal. **This is the fallback if TanStack Start's RC maturity is a concern** (see §7). |
| **Fastify** | Minimal, very fast (~62k req/s), JSON-schema validation. Same "separate backend" drawback as Nest, with less structure (no DI). |
| **Hono** | Smallest/fastest (~78k req/s), multi-runtime/edge. Great backend, but still a separate service and you assemble your own structure. |

### 3.3 Full-stack frameworks (one consolidated app — the actual contenders)

| Option | Verdict |
|---|---|
| **TanStack Start** ✅ | **Chosen.** Vite + Nitro + TanStack Router; React 19/TS; SSR + server functions + API routes. **Keeps Vite** (Tailwind/shadcn/`React.lazy` carry over). Nitro deploys to a long-lived Node server _or_ serverless. Maturity: **Release Candidate** — feature-complete, stable API, "stable enough to ship real SaaS." |
| **React Router v7** (framework mode) | The conservative runner-up. Vite-based; **absorbed Remix**; production-proven 3+ yrs, Shopify-backed; loaders/actions + resource routes for REST. **Recommended swap-in if you want a longer-proven track record than TanStack Start's RC** — same Vite + Node-server benefits, slightly different data idiom. |
| **Next.js** (self-hosted `standalone`) | Rejected: **replaces Vite with Turbopack** (defeats "keep Vite"), most migration work of any option, and no advantage over TanStack Start on this stack. Cron only works long-lived (via `instrumentation.ts`), never on serverless. |
| **Vike** | Viable but lower-level/modular — you wire your own server (Hono/Express). More assembly than TanStack Start for no clear win here. |
| **Astro** | Vite-based but content-site oriented; weaker fit for a data-heavy dashboard SPA. |
| **Vite + Hono plugin** | Keeps Vite and unifies dev, but it's "SPA + separate Hono backend in one repo," not a full-stack framework — less integrated than TanStack Start. |

### 3.4 Deployment model — long-lived server vs serverless

This was the pivotal call, because it decides whether the scheduler/DB/caches port 1:1 or get
re-architected.

| | **Long-lived Node server** ✅ (chosen) | Serverless |
|---|---|---|
| Scheduler | `node-cron` — **1:1 port** of APScheduler | Rebuild around **vendor cron** (see table below) |
| DB | standard pooled `pg` | serverless driver / per-invocation pooling |
| In-process caches (CIK map, LM lists) | persist for process lifetime | reload every cold start |
| Heavy endpoints (5 MB filing fetch + parse, ingestion loop) | no timeout worries | must fit function timeout |
| Ops | you run an always-on process | zero server mgmt |

**Vendor managed-cron** (researched, in case serverless is chosen later):

| Vendor | Min interval (free) | Catch for this app |
|---|---|---|
| **Vercel Cron** | **Once/day on Hobby**; per-minute needs **Pro ($20/mo)** | Hourly ingestion → needs Pro |
| **Cloudflare Workers Cron** | 1 min; 5 triggers free | Free tier = **10ms CPU/invocation** — too little for EDGAR/sentiment; needs paid |
| **Netlify Scheduled Functions** | standard cron | **30s execution limit**; consumes credit pool |
| **AWS Lambda + EventBridge** | any | Most flexible, most ops overhead |
| **Render / Railway cron** | any | It's a **scheduled container** — effectively the long-lived model |

**Decision:** deploy TanStack Start via **Nitro's Node preset to Render/Railway/Fly** — a long-lived
process. This keeps the scheduler trivial _and_ still gives one same-origin deploy. (Nitro can also
target serverless later without touching the backend logic, so this door stays open.)

---

## 4. Dependency replacement map

| Python dependency | Role | TypeScript / npm replacement | Confidence |
|---|---|---|---|
| **yfinance** | Yahoo quotes/history/search/profile | **`yahoo-finance2`** (v4): `quote`, `chart`, `search`, `quoteSummary` | High — near drop-in |
| **pandas** | DataFrame ops _inside_ yfinance_client | **None needed** — `yahoo-finance2` returns plain objects | High |
| **requests** | SEC EDGAR HTTP | native **`fetch`** | High |
| **beautifulsoup4** | strip HTML from filings | **`cheerio`** (or `node-html-parser`) | High |
| **FastAPI + uvicorn + starlette** | web framework | **TanStack Start** API routes / server functions (Nitro server) | High |
| **pydantic** | request/response models & validation | **`zod`** + inferred TS types | High |
| **SQLAlchemy** | ORM / models | **Drizzle ORM** | High |
| **psycopg2-binary** | Postgres driver | **`pg`** / **`postgres`** with a standard pooled connection (long-lived process) | High |
| **APScheduler** | in-process cron | **`node-cron`** in a Nitro startup plugin — **1:1 port** | High |
| **python-dotenv** | env loading | Vite/Nitro env + **`zod`** validation | High |
| LM word lists (`data/lm/*.txt`) | sentiment data | **copy verbatim**, load with `fs` | High |

**No blocking gap.** `yahoo-finance2` covers all six Yahoo endpoints, SEC EDGAR is plain JSON, and on
a long-lived Node server the scheduler, DB pool, and in-process caches all port 1:1.

---

## 5. Effort breakdown

### 5a. Backend logic → `src/server/` (framework-agnostic TS)

| Component | Py LOC | Complexity | Days |
|---|---|---|---|
| Project scaffold (TanStack Start app, Nitro Node preset, tsconfig, env/zod) | — | Low-Med | 1.0 |
| `config.py` → zod-validated env module | 91 | Low | 0.5 |
| `db.py` + `store.py` → Drizzle schema + race-safe upsert (pooled client) | 117 | Medium | 1.5 |
| `sentiment.py` → port + copy LM data | 69 | Low | 0.5 |
| `yfinance_client` → `yahoo-finance2` service (field mapping, degrade-to-empty) | 214 | Medium | 2.0 |
| **`sec_edgar` → fetch + cheerio + XBRL normalization** | 421 | **High** | 4.0 |
| `ingestion` + scheduler → `node-cron` in a Nitro startup plugin (**1:1**) | 76 | Low | 0.5 |
| 9 REST API routes (validation, error mapping, cache-aside, TTLs) | 563 | Medium | 3.0 |
| Pydantic models → zod schemas / TS types | — | Low-Med | 1.0 |
| **Subtotal — implementation** | | | **~14** |

### 5b. Test port (~1,400 LOC pytest → Vitest)

Mock `yahoo-finance2` and `fetch`; re-express the API/EDGAR/store/ingestion suites. Test porting is
roughly as much work as the code and is essential to prove **output parity**. The existing Playwright
e2e (which hits real `/api/...` endpoints) transfers with minimal change because we keep the REST surface.

| | Days |
|---|---|
| API + provider + store + ingestion suites → Vitest | **~5.5** |

### 5c. Frontend consolidation (Vite SPA → TanStack Start)

Cheap **because Vite stays**: `vite.config.ts`, Tailwind v4, shadcn, and Vite plugins carry over.
Work is moving components into TanStack Router's file-based routes, pointing `axios` at same-origin
`/api/...` (or later swapping to server functions), keeping `React.lazy` chart splitting (or Router
route-level splitting), and reconfiguring Vitest/Playwright.

| | Days |
|---|---|
| Move SPA into TanStack Start | **~2.5–3** |

### 5d. Integration, parity, deploy

JSON-shape parity check against the live Python API, pooled Neon connection, Nitro Node build +
container, deploy to Render/Railway/Fly, health-check + process manager, single-instance scheduler
verification.

| | Days |
|---|---|
| Integration + parity + deployment | **~3.5** |

### 5e. Total

| | Ideal days | + 20% buffer | Calendar (1 dev) |
|---|---|---|---|
| **TanStack Start, consolidated app** (5a+5b+5c+5d) | **~26** | **~31** | **~6–6.5 weeks** |

_Buffer is 20% (not 25%): the long-lived Node deploy removes the two biggest unknowns — serverless
cron re-architecture and per-invocation DB/caching — so variance is lower._

**$ range** (blended mid/senior rate **$400–800/day**, an assumption, not a quote): **~$10k – $25k.**

---

## 6. Phased plan

Sequenced to de-risk the hard part first and keep a shippable app throughout.

1. **Phase 0 — Scaffold (0.5–1d).** TanStack Start app, Nitro Node preset, `src/server/` layout,
   Drizzle + pooled Neon, zod env. CI runs typecheck/lint/test.
2. **Phase 1 — SEC EDGAR module + its tests, first (≈5d).** The single largest source of estimate
   variance (subtle XBRL period classification). **Port test-first** against the existing
   `test_sec_edgar` fixtures to lock behavioral parity before anything depends on it.
3. **Phase 2 — Remaining backend (≈7d).** `yahoo-finance2` provider, store/Drizzle upsert, sentiment
   + LM data, config, the 9 REST API routes, and the `node-cron` ingestion plugin. Prove JSON parity
   endpoint-by-endpoint against the live Python API.
4. **Phase 3 — Frontend consolidation (≈3d).** Move the React 19 SPA into TanStack Start routes,
   same-origin `/api/...`, keep charts lazy. Port Vitest; re-point Playwright e2e.
5. **Phase 4 — Integration & deploy (≈3.5d).** Nitro Node build, Render/Railway/Fly, single-instance
   scheduler, parity sign-off, cut over.
6. **(Optional, later) Phase 5 — Server-function simplification.** Replace internal `axios` calls
   with typed server functions endpoint-by-endpoint to delete boundary zod; keep REST routes for any
   external/e2e consumers.

---

## 7. Risks & decisions

1. **TanStack Start is at RC.** Feature-complete with a stable API and usable for production, but
   younger than the alternatives. **Mitigation / fallback:** **React Router v7** (Vite-based, Remix
   successor, Shopify-backed, 3+ yrs proven) is a near-equivalent swap-in with the same Vite +
   long-lived-Node benefits; or **NestJS + keep the separate Vite SPA** if you'd rather not
   consolidate at all. The ~14-day backend core is identical under all three, so this choice is
   reversible late.
2. **`yahoo-finance2` is unofficial and can break without notice** — identical fragility to today's
   yfinance (no net-new risk). Requires **Node 22+** and must run server-side (fine). A full rewrite
   is the natural moment to weigh the already-scaffolded paid providers (Twelve Data / Finnhub).
3. **SEC EDGAR XBRL normalization is the hard part** (~400 LOC of subtle period classification:
   duration vs. instant facts, 10-K/10-Q span heuristics, restatement ordering). Highest chance of
   behavioral drift — **port test-first** (Phase 1).
4. **Scheduler must run in exactly one instance.** `node-cron` in a Nitro startup plugin ports the
   APScheduler job 1:1, but if you scale the app horizontally, pin ingestion to a single replica (or
   use a leader lock) — exactly as the current `INGEST_ENABLED` note warns.
5. **DB pool + in-process caches port 1:1** on the long-lived server — standard `pg` pool, and the
   `lru_cache` (CIK map + LM lists) becomes a module-scope cache that persists for the process's life.
6. **You lose FastAPI's free OpenAPI `/docs`.** If the docs are used, generate an OpenAPI spec from
   the zod schemas (`zod-openapi` / `@asteasolutions/zod-to-openapi`) — ~0.5 day. (This is one area
   where the NestJS fallback is turnkey via `@nestjs/swagger`.)
7. **`pandas` needs no port** — confined to `yfinance_client`, it vanishes with the `yahoo-finance2` swap.

---

## 8. Bottom line

Migrate to a **single TanStack Start app on a long-lived Node deploy**. It's the only researched
option that hits every goal — full-TS, one deploy, **keep Vite**, working scheduler — at **~31 days
(buffered) / ~6–6.5 weeks / ~$10k–25k**. Port the **SEC EDGAR module and its tests first**; keep the
**REST API surface** for parity and adopt server functions later. If TanStack Start's RC status is a
blocker, **React Router v7** is a drop-in-grade fallback with the same shape, and **NestJS + separate
Vite SPA** is the conservative non-consolidated option — the backend core is identical either way.

---
_Sources:
[yahoo-finance2 (npm)](https://www.npmjs.com/package/yahoo-finance2),
[gadicc/yahoo-finance2 (GitHub)](https://github.com/gadicc/yahoo-finance2),
[SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces),
[TanStack Start overview](https://tanstack.com/start/latest/docs/framework/react/overview),
[TanStack Start vs Next.js vs React Router](https://tanstack.com/start/latest/docs/framework/react/comparison),
[TanStack Start server functions](https://tanstack.com/start/latest/docs/framework/react/guide/server-functions),
[React Router v7 (framework mode)](https://reactrouter.com/),
[NestJS vs Fastify vs Hono, 2026 (Encore)](https://encore.dev/articles/nestjs-vs-fastify-vs-hono),
[Vercel Cron limits](https://vercel.com/docs/cron-jobs),
[Cloudflare Workers Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/),
[Netlify Scheduled Functions](https://docs.netlify.com/build/functions/scheduled-functions/)._
