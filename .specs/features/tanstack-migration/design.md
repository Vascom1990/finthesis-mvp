# TanStack Start Migration — Design

> Architecture and component mapping for the spec. Grounded in `docs/migration-estimate.md` §2/§4 and the
> live codebase. Where a TanStack Start API detail is version-specific, it is flagged **[verify at
> Phase 0]** — resolve against the installed TanStack Start docs (Context7 / official docs) before coding.

## 1. Target structure (repo root)

```
finthesis-mvp/                    ← one Vite + TanStack Start app after cutover
├─ src/
│  ├─ routes/                     ← TanStack Router file-based routes
│  │  ├─ __root.tsx               ← root layout (shell, providers)
│  │  ├─ index.tsx                ← the dashboard (moved from frontend/src/App.tsx)
│  │  └─ api/                     ← REST API routes (server), one file per endpoint group
│  │     ├─ price.$ticker.ts
│  │     ├─ price.$ticker.snapshot.ts
│  │     ├─ history.$ticker.ts
│  │     ├─ search.ts
│  │     ├─ overview.$symbol.ts
│  │     ├─ dividends.$symbol.ts
│  │     ├─ statements.$symbol.ts
│  │     ├─ filings.$symbol.ts
│  │     ├─ filings.$symbol.sentiment.$accession.ts
│  │     └─ news.$symbol.ts
│  ├─ features/                   ← the existing 7 feature folders, moved ~unchanged
│  │  └─ {overview,prices,search,dividends,statements,filings,news}/
│  ├─ components/ hooks/ lib/     ← moved unchanged (Panel, http.ts, utils.ts, useResource)
│  ├─ server/                     ← ported backend (framework-agnostic TS)
│  │  ├─ providers/
│  │  │  ├─ yahooFinance.ts       ← yfinance_client → yahoo-finance2
│  │  │  ├─ secEdgar.ts           ← sec_edgar → fetch + cheerio + XBRL normalization
│  │  │  └─ finnhub.ts            ← finnhub_client → fetch
│  │  ├─ store.ts                 ← store.py → Drizzle race-safe upsert
│  │  ├─ sentiment.ts             ← sentiment.py (+ data/lm/*.txt copied verbatim)
│  │  ├─ db.ts                    ← Drizzle client (pooled pg) + schema
│  │  ├─ config.ts                ← config.py → zod-validated env
│  │  ├─ ingestion.ts             ← ingestion.py → node-cron job body
│  │  └─ http-errors.ts           ← ApiError → status+detail mapping (replaces HTTPException)
│  └─ data/lm/*.txt               ← Loughran-McDonald word lists, copied verbatim
├─ nitro plugin (startup)         ← starts node-cron once on server boot (Node output only)
├─ drizzle/                       ← migrations / schema snapshot
├─ vite.config.ts                 ← TanStack Start plugin + existing Vite/Tailwind config
├─ e2e/                           ← Playwright, re-pointed to same-origin
└─ package.json / tsconfig.json / .env.example
```

**During migration** (root-replace): the new tree grows at the root while old `frontend/` and
`backend/` remain until each area reaches parity. A **`pre-migration` git tag** is cut before Phase 0
as the live parity reference. `backend/` is deleted last (Phase 4), after the parity diff signs off.

## 2. Component mapping (Python → TypeScript)

| Python module | TS target | Notes |
| ------------- | --------- | ----- |
| `config.py` | `src/server/config.ts` | zod schema; parse `process.env` once at module load; fail-fast on missing `DATABASE_URL`; same defaults (`CORS_ORIGINS`→unused same-origin but kept for any tooling, `INGEST_*`, `TRACKED_TICKERS=AAPL`). |
| `db.py` + `store.py` | `src/server/db.ts` + `src/server/store.ts` | Drizzle table `cached_payloads` (`id, symbol, source, payload_type, as_of tz, data jsonb`), unique `(symbol, payload_type)`. `write_payload` = insert `.onConflictDoUpdate` on the unique constraint → **one statement, atomically race-safe** (simpler than the Python read-then-insert-catch, same outcome). |
| `sentiment.py` | `src/server/sentiment.ts` | Port tokenization + LM counting; load `data/lm/*.txt` with `fs` once (module-scope cache = the `lru_cache`). Score = `(pos−neg)/(pos+neg)` clamped — **replicate exact formula from `sentiment.py`** [verify tokenization regex]. |
| `providers/yfinance_client.py` | `src/server/providers/yahooFinance.ts` | Map `yahoo-finance2` `quote`/`chart`/`search`/`quoteSummary` to the 5 named-tuple shapes. Degrade-to-None on error. `pandas` gone. |
| `providers/sec_edgar.py` | `src/server/providers/secEdgar.ts` | `fetch` + `cheerio`. **The hard part** — XBRL companyfacts normalization: duration-vs-instant fact selection, annual/quarterly bucketing, 10-K/10-Q span heuristics, restatement (most-recent-first) ordering. Port **test-first**. CIK map cached module-scope. |
| `providers/finnhub_client.py` | `src/server/providers/finnhub.ts` | `fetch` Finnhub `company-news`; map to `{headline, source, url, published}`; None on missing key/failure. |
| `providers/__init__.py:normalize_ticker` | `src/server/providers/index.ts` | Shared ticker normalization — port exactly (uppercasing/trim). |
| `ingestion.py` | `src/server/ingestion.ts` + Nitro startup plugin | Job body is plain TS; the **plugin** schedules it via `node-cron` when `ingest_enabled`, single instance. |
| FastAPI routes (`main.py`) | `src/routes/api/*.ts` | Each route: parse/validate params (zod) → call server module → map result/absent/failure to status+JSON. `HTTPException` → a small `ApiError{status, detail}` thrown and caught by a shared handler, or returned directly. **Preserve field order and key names.** |
| Pydantic response models | zod schemas + inferred TS types in a shared `src/server/schemas.ts` (or per-route) | Response shape is the parity contract; the frontend imports the inferred types (shared types goal). |
| `conftest.py` fixtures | Vitest setup + copied fixture files | Hermetic test DB [mechanism chosen Phase 0]. |

## 3. Key design decisions (feed STATE.md as AD-NNN at Design sign-off)

1. **Upsert simplification, same guarantee.** Python does read → insert → catch `IntegrityError` →
   update. Drizzle's `insert(...).onConflictDoUpdate({ target: unique, set: {...} })` collapses this to
   one atomic statement with identical end-state (P1-CORE-1). We keep `read_payload` separate for the
   cache-aside freshness check. **This is a refactor, not a behavior change** — the parity test asserts
   single-row-last-write-wins.

2. **Error mapping via a thrown `ApiError`.** FastAPI's `HTTPException(status, detail)` maps to a tiny
   `class ApiError extends Error { status; detail }`. Routes throw it; a shared wrapper turns it into
   `Response.json({ detail }, { status })`. Uncaught errors → 500, but every provider is best-effort so
   parity routes never leak one (API-11). Validation failures (bad `period` enum) → **422** to match
   FastAPI's query-validation status (API-3) [verify TanStack route validation surfaces 422, else map
   zod parse error → 422 explicitly].

3. **Response shape ownership.** zod schemas mirror the Pydantic models field-for-field **in the same
   order**. `model_dump()`'s key order and the `datetime` "Z"-suffix formatting (news) are reproduced
   exactly — these are observable in the JSON and thus part of parity.

4. **CIK map + LM lists as module-scope caches.** Python's `lru_cache` → top-level `const` populated on
   first use; persists for the process lifetime on the long-lived Node server (est. §7.5).

5. **Same-origin frontend.** `lib/http.ts` base URL becomes `''` (relative `/api/...`); axios stays or is
   trivially swapped to `fetch` — **keep axios** to minimize FE churn (est. §5c). CORS middleware deleted.

6. **Charts stay lazy.** Keep `React.lazy` + Suspense exactly as today (CLAUDE.md convention) so Recharts
   stays out of the initial chunk; TanStack Router route-level splitting is available but not required.

7. **Hermetic test DB — RESOLVED at Phase 0 (T7): `pglite`.** Chosen over testcontainers (heavier,
   CI-dependent, slower per-test) and a sqlite dialect (real dialect-drift risk on `onConflict` +
   `jsonb`, the two things this schema leans on hardest). `@electric-sql/pglite` + `drizzle-orm/pglite`
   gives a fresh in-process Postgres-compatible database per test via `createTestDb()`
   (`src/test/db.ts`), with the **real generated migration** (`drizzle/*.sql`, from T2) applied via
   `drizzle-orm/pglite/migrator`'s `migrate()` — so the hermetic suite exercises the actual SQL
   production runs, not a hand-rolled equivalent. Verified empirically: insert/select round-trips,
   the named unique constraint (`uq_symbol_payload_type`) rejects a duplicate `(symbol,
   payload_type)` insert, and two `createTestDb()` calls are fully isolated from each other — see
   `src/test/db.test.ts`. No blocking issues; this also confirms T2's "migration applies cleanly"
   criterion (deferred to T7 since T2 alone has nothing to apply it against).

## 4. Knowledge Verification Chain notes

- **Step 1–2 (codebase/docs):** endpoint contracts, TTLs, error codes, store semantics all read from
  source (`main.py`, `store.py`, `config.py`) — high confidence, encoded in the spec.
- **Step 3–4 (Context7/web) — do at Phase 0, before scaffolding:** exact TanStack Start API-route file
  conventions and signature, Nitro Node preset config, TanStack Start + Vite 8 plugin setup, whether
  route param validation emits 422. The estimate cites these but the **precise current API must be
  verified against installed-version docs** — do not scaffold from memory.
- **Step 5 (flagged uncertain):** the `[verify ...]` tags above. Notably: TanStack Start's exact
  server-route response API and the 422 validation behavior — **verify, don't assume.**

## 3.8 Phase 0 verification notes (T1 — resolves the `[verify]` tags in §4)

Verified against installed-version docs (WebFetch on tanstack.com/nitro.build, since Context7 MCP
was unavailable in the Execute session) **and** empirically against the actually-installed packages
(`npm view`, a real `vite dev` boot, a real `vite build` + `node .output/server/index.mjs` run) —
per the Knowledge Verification Chain, live behavior of the installed version is the strongest signal
when docs for a fast-moving pre-1.0/beta stack disagree with each other.

- **Packages or scope note**: `@tanstack/react-start` (^1.168.32, stable `latest` dist-tag — not
  `alpha`/`beta`) + `@tanstack/react-router` (^1.170.18). The Nitro v3 integration ships as a
  **separate** package, `nitro` (not `nitropack`, which is Nitro v2), currently
  `3.0.260610-beta` — this is genuinely pre-1.0/beta upstream, consistent with the design doc's
  original flag. No blocking issues hit; recorded here as a known risk to watch on future `npm
  update`.
- **`vite.config.ts` shape**: `plugins: [tailwindcss(), tanstackStart(), nitro(), viteReact()]`
  — `tanstackStart` from `@tanstack/react-start/plugin/vite`, `nitro` from `nitro/vite`. No
  `nitro-v2-vite-plugin` (that's the legacy Nitro v2 path); no separate client/ssr entry files
  needed — the plugin supplies default entries.
- **Node preset resolution — empirically confirmed**: calling `nitro()` with **no explicit
  `preset` option** already targets Node. The build log prints `Building [Nitro] (preset:
  node-server, ...)` and the resulting `.output/server/index.mjs` starts as a plain `node
  .output/server/index.mjs` long-lived process (verified: boots, answers `GET /` with 200,
  shuts down gracefully on SIGINT/SIGTERM with an explicit "Stopping server gracefully" step).
  So **`nitro()` with no options already satisfies "Nitro Node preset"** — no `{ preset:
  'node-server' }` override needed, though it's the same value if made explicit later.
- **File-based API routes**: confirmed via docs (not yet exercised in Phase 0 — first real usage
  is T5's `/health` route) — `createFileRoute('/path')({ server: { handlers: { GET: async
  ({ params, request }) => Response.json(...) } } })`; `Response.json(...)` sets
  `Content-Type: application/json` automatically; status codes are set manually
  (`new Response(..., { status: 404 })`) — confirms design §3 decision 2 (`ApiError` → manual
  status mapping, no framework-level 422 auto-mapping to rely on — zod parse failures must be
  mapped to 422 explicitly in each route, as already flagged).
- **`verbatimModuleSyntax`**: the official "Build a Project from Scratch" guide explicitly says
  to leave it **disabled** ("to prevent server bundles leaking into client bundles") — the
  scaffolded root `tsconfig.json` intentionally drops the `verbatimModuleSyntax: true` that
  `frontend/tsconfig.app.json` had; this is a deliberate deviation from directly copying the old
  frontend tsconfig, not an oversight.
- **Vitest environment**: root `vite.config.ts`'s `test.environment` is set to `'node'` (not
  `'jsdom'`) for Phase 0 — Phase 0's suites are all server-side (config/store/sentiment). jsdom +
  Testing Library setup is reintroduced when the frontend moves into `src/` (tasks.md T24), to
  avoid porting frontend test scaffolding ahead of the frontend code it serves.

## 5. Risk-ordered sequencing (drives tasks.md)

Matches est. §6, de-risking the hard part first: **Phase 0 scaffold → Phase 1 EDGAR test-first →
Phase 2 rest of backend + routes + ingestion → Phase 3 frontend → Phase 4 integration/parity/deploy.**
Phase 1 before Phase 2 is deliberate: EDGAR XBRL normalization is the highest-variance component
(spec P1-EDGAR / est. §7.3), so its behavioral parity is locked by tests before any route depends on it.
