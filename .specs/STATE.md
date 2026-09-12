# Project State

Project memory for spec-driven work. Decisions are durable; Handoff is the in-flight snapshot.

## Decisions (AD-NNN)

### AD-001 — News providers: Finnhub only this ticket
Company news (#38) uses **Finnhub `company-news` only**. The Marketaux fallback named in the
ticket is deferred to a small fast-follow. **Why:** Finnhub's free tier is generous (60
calls/min, company news included) and the 30-min cache (AD-002) already covers short provider
outages, so a second provider adds little for the MVP while doubling code + tests. Marketaux's
free tier is capped at 100 requests/day — a weak backup.

### AD-002 — News caching: cache-aside, 30-min TTL, stale-on-failure
News is cached in the normalized store (`payload_type="news"`), 30-minute TTL, mirroring the
statements/filings cache-aside flow. On provider failure/absence, serve a stale cache if present.
**Why:** balances freshness against the free-tier rate limit; gives a graceful degrade path.

### AD-003 — News ingestion: endpoint-only
No scheduled ingestion job in #38 — on-demand cache-aside endpoint only. **Why:** background jobs
are off by default (`INGEST_ENABLED=false`), so a job has no user-visible effect today; it's
cleanly a later ticket.

### AD-004 — News bounds: 20 items, last 30 days, newest-first
Fetch ticker-tagged articles from the last 30 days, sort newest-first, cap at 20. **Why:** the
API imposes no small per-request cap, so this is a display choice; 30-day window keeps
lightly-covered symbols from looking empty, the cap of 20 bounds noisy large-caps.

### AD-005 — Empty / non-US / unknown symbol → 200 with `news: []`
News providers are global (not CIK/US-gated like EDGAR). No articles — whether a quiet symbol,
an unknown one, or an unsupported market — is a normal empty state: return `200 {news: []}`, not
404, mirroring the dividends endpoint. **Why:** empty is indistinguishable from unknown upstream;
a friendly empty panel beats a misleading error.

### AD-006 — Provider is best-effort; keyless dev degrades to empty
The Finnhub client follows the `providers/` contract: transport/parse failures and a missing
`FINNHUB_API_KEY` log and return an empty result rather than raising. Without a key (dev/tests),
the endpoint returns `200 {news: []}`. Tests mock the provider — no network/key needed.

### AD-007 — Split packaging: P1 in #38, browsing (P2) in a follow-up
#38 ships **P1 only** — the default cached feed. The custom date-range/count/pagination browsing
(**P2**) is fully designed and folded into the spec but ships as a **separate follow-up ticket**.
**Why:** P2 is ~2–3× the core in UI + plumbing; P1 delivers standalone value and P2 builds on it
with no rework, keeping each PR reviewable.

### AD-008 — P2 browsing shape (design captured, not built in #38)
Range picker (from–to; Finnhub always needs both) clamped to `[today − 1yr, today]`; free-input
count soft-capped at 200; **custom queries uncached** (cache serves only the default feed);
**client-side pagination** over the fetched set with items-per-page presets 5/10/15/20 (default 10).
**Why:** Finnhub can't paginate (single-shot date-range response) and only serves ~1yr of history,
so pagination is client-side and the calendar is clamped; live custom queries avoid multiplying
cache-key cardinality.

### AD-009 — TanStack Start migration: framework, layout, deploy
Migrate React+FastAPI → a **single TanStack Start** app (Vite + Nitro + TanStack Router),
**Nitro Node preset**, long-lived process. **Root-replace** layout: new app at repo root; a
**`pre-migration` git tag** is the live parity reference; old `frontend/`+`backend/` removed
progressively (backend last, after Phase 4 sign-off). **Why:** only option hitting all goals —
full-TS, one deploy, keep Vite, working scheduler (docs/migration-estimate.md §0). TanStack Start chosen
over the React Router v7 / NestJS fallbacks (user-confirmed); RC status accepted, reversible late
since the ~14-day backend core is framework-agnostic.

### AD-010 — Parity is the migration's primary, testable goal
Success = **behavioral parity** across all **10 endpoints / 3 providers** (yfinance, SEC EDGAR,
**Finnhub news** — the estimate's "9 endpoints / 2 providers" predates #38). Ported Vitest suites
assert **exact values** vs copied Python fixtures; a live diff vs the `pre-migration` tag asserts
**shape/key-order/type** (values drift with live data). Field order + key names + the news "Z"-suffix
datetime are observable and thus part of parity. **Why:** "migration" only means anything if outputs
match; must be expressed as tests, not vibes.

### AD-011 — Dependency + design choices for the port
`yahoo-finance2` (Node 22+) replaces yfinance (`pandas` disappears); native `fetch`+`cheerio` for
EDGAR; `fetch` for Finnhub; **Drizzle** over pooled `pg`; **zod** env module replaces `config.py`;
**node-cron** in a Nitro startup plugin replaces APScheduler (1:1, `INGEST_ENABLED`-gated,
single-instance). Store upsert simplifies to Drizzle `insert().onConflictDoUpdate()` — one atomic
statement, **same last-write-wins guarantee** as the Python read-then-catch. **Why:** est. §4 map;
all High-confidence, no blocking gap.

### AD-012 — EDGAR ported test-first, before anything depends on it
SEC EDGAR XBRL normalization (~400 LOC: duration-vs-instant, 10-K/10-Q span heuristics, restatement
ordering) is the highest-variance component (est. §7.3). Phase 1 ports it **test-first** against the
existing `test_sec_edgar` fixtures to lock behavioral parity before Phase 2 routes use it. **Why:**
de-risk the hard part first; the fixtures are the parity oracle.

### AD-013 — Open item deferred to Design/Phase 0: hermetic test DB
The Drizzle test-DB mechanism (**pglite** [leaning] vs testcontainers vs sqlite-dialect) is unresolved;
it affects only test infra, not any requirement's outcome, so it's safe to pick at Phase 0. **Why:**
tests must stay hermetic like today's pytest (no real Neon), but the choice doesn't change parity.

### AD-015 — Hermetic test DB: pglite (resolved at Phase 0 / T7)
Ported Vitest suites use `@electric-sql/pglite` (in-process Postgres WASM) via
`drizzle-orm/pglite`, with the real generated migration (`drizzle/*.sql`) applied through
`drizzle-orm/pglite/migrator`'s `migrate()` — `src/test/db.ts`'s `createTestDb()` gives each
test a fresh, isolated database. Chosen over testcontainers (heavier/CI-dependent) and a
sqlite dialect (dialect drift on `onConflict`/`jsonb`, which this schema depends on).
Verified: insert/read round-trip, the `(symbol, payload_type)` unique constraint rejects a
duplicate insert, and two harness instances don't share state. This also closes T2's deferred
"migration applies cleanly" criterion — T2 had nothing to apply the migration against until
T7's harness existed. **Why:** real Postgres semantics without a container, matching how
`backend/conftest.py`'s in-memory SQLite keeps pytest hermetic today, but without the
dialect-drift risk SQLite would introduce for `jsonb`/`ON CONFLICT`.

### AD-014 — Execute approach: sub-agent batching + T7 reorder confirmed
User confirmed (2026-07-23): execute via 4 sequential phase-batch sub-agents (Batch1=Phase0[T1,T2,T7,
T3,T4,T5,T6]; Batch2=Phase1+2a[T8-T15]; Batch3=Phase2b+3[T16-T25]; Batch4=Phase4[T26-T30]), each doing
implement→gate→atomic-commit per task, reporting a compact summary before the next batch starts. Also
confirmed: resolve the flagged T4→T7 cross-phase dependency by moving T7 (fixtures + hermetic test-DB
harness) into Phase 0 ahead of T4, rather than merging the harness inline into T4. tasks.md updated
accordingly. **Why:** tasks.md's default resolution for both; user picked the "(Recommended)" options.
A fresh Verifier sub-agent runs automatically after T30 per the skill's Critical Rules.

### AD-016 — Watchlist (#45): global shared list; P2 ingestion split to a follow-up
Watchlist is **one global shared list** (no auth/user concept — app has none). Four locked
decisions (context.md D1–D4): (D1) global shared table; (D2) ingestion reads the watchlist,
env `TRACKED_TICKERS` as fallback; (D3) membership persisted, active ticker is client-side
state defaulting to first item / `AAPL`; (D4) accept any normalized (trim+upper) symbol, no
provider validation, dedupe, soft-cap 50. **Packaging:** #45 ships **P1 only** (WATCH-01…11 —
CRUD API + sidebar + selection drives dashboard); **P2 (WATCH-12/13, ingestion coupling) is a
separate follow-up ticket/PR** (user-confirmed 2026-08-10), mirroring the news #38 → #79 split
(AD-007) and keeping ingestion changes clear of the in-flight provider PR #87. Mutations return
`200 { symbols }`; add-race safe via a unique `symbol` constraint + `onConflictDoNothing`.

### AD-017 — First post-migration UI dependency: vendored shadcn calendar, lazy-loaded
The news browsing picker (#79) uses the **vendored shadcn `calendar` + `popover`** primitives,
adding **`react-day-picker`** (which pulls `date-fns@4` + `@date-fns/tz`) as the first new
runtime UI dependency since the TanStack Start port. It is **`React.lazy`-loaded behind a
collapsed disclosure**, so it never enters the initial chunk. Popover needs no new dependency —
the `radix-ui` unified package is already installed. **Why:** user-chosen over native
`input[type=date]` for design-system consistency and real range selection with disabled days;
the bundle cost is real, so CLAUDE.md's existing rule for Recharts (keep heavy chart/widget code
behind `React.lazy` or it lands in the main chunk) is applied to it. Any future heavyweight UI
dependency follows the same rule: vendored, wrapped, lazy-loaded.

---

## Handoff

**Feature:** company-news **P2** (#79) — date-range + count browsing with client-side pagination.
**Branch:** `feature/79-news-browsing`, cut from `develop` at 98eed96.
**Phase:** COMPLETE — T8…T17 implemented, standalone verification **PASS** (`validation.md`), pushed as **PR #90** → `develop` (reviewer Khinse6). All four CI checks green on Node 22, which also confirmed the local failures were environmental.
**Artifacts:** `.specs/features/company-news/design.md` (P2 section appended: architecture, reuse table, 7 components, error table, 7 risks, 8 tech decisions), `tasks.md` (P2 section: 10 tasks T8–T17 / 3 phases, coverage matrix, gate commands, all 4 validation tables clean), `spec.md` traceability updated (NEWS-11…16 → T8–T17).
**Decisions:** AD-017 above; conforms to AD-001…AD-008 and AD-015. Nothing superseded.
**Open items for Execute:**
1. **Rebase whichever of #87 / #90 merges second** — they edit the same two backend files (`src/server/providers/finnhub.ts`, `src/routes/api/news/$symbol.ts`) in disjoint hunks.
2. **Verification independence** — the skill's fresh-Verifier sub-agent could not be dispatched in this session, so `validation.md`'s P2 report is the documented standalone fallback, run by the author. The discrimination sensor (7/7 killed) is empirical either way; the AC table would benefit from a human pass.
3. **Flagged, out of scope:** PR #87 added a parallel `docs/specs/` tree whose `STATE.md` restarts AD numbering at AD-001, colliding with this file's AD-001…AD-017. Needs resolving in #87's review — this ticket keeps writing to `.specs/`.
4. **Known flake** `Dividends.test.tsx > renders the mini bar chart` is the documented gate exception (see the feature's `context.md`).
**Next step:** awaiting review on #90. Whichever of #87 / #90 merges second must rebase — they edit the same two backend files (`providers/finnhub.ts`, `routes/api/news/$symbol.ts`) in disjoint hunks.

---

**Feature:** watchlist (#45) — persisted global watchlist + sidebar driving the dashboard.
**Branch:** `feature/45-watchlist` (current, **not yet pushed**; branched off `develop`).
**Phase:** EXECUTE COMPLETE — T1…T10 implemented, each gated and atomically committed. Verifier
returned **PASS** (6/6 injected faults killed); report at `.specs/features/watchlist/validation.md`.
Its ranked gaps were then closed (all-six-panel AC10 assertion, 32-char boundary, two spec-precision
clarifications).
**Gates at completion:** `lint` clean, `typecheck` clean, **383 unit tests**, **89 e2e** (89/89 at
`--workers=1`, matching CI).
**Scope shipped:** WATCH-01…11 + **WATCH-14** (star shortcut beside the search, added mid-Execute at
user request 2026-08-17). WATCH-12/13 (ingestion) still deferred to the follow-up PR per AD-016.
**Next step:** push the branch and open a PR against `develop` (reviewer: the other maintainer);
then raise the P2 ingestion follow-up ticket.

**Environment findings (this machine, not the repo):**
- System Node is **v26**, which breaks every jsdom test (React's CJS entry under Vite's module
  runner). CI uses Node 22. A portable Node 22 lives at `C:\Users\User\.local\node-v22.23.2-win-x64`
  — prepend it to `PATH` before any npm/npx command.
- PGlite's WASM cold start exceeds Vitest's 5s default here; run `npx vitest run --testTimeout=30000`.
- `npm run format:check` flags ~160 files because `core.autocrlf=true` checks out CRLF while oxfmt
  expects LF. Local-only; CI (LF checkout) is green. Consider a `.gitattributes`.
- The Neon DB's drizzle journal was **empty** while `cached_payloads` existed (legacy Python-era
  table, alongside a now-dead `daily_prices`), so `db:migrate` failed on migration 0000. Baselined
  by inserting the 0000 journal row; 0001 (watchlist) then applied cleanly.
- e2e locally runs against **remote Neon**, so parallel workers flake on unrelated specs
  (filings/statements). `--workers=1` is green. CI uses a local Postgres container.

---

## Prior feature (archived)

**tanstack-migration:** DONE — full React+FastAPI → single TanStack Start app shipped; the app now lives at the repo root. (See AD-009…AD-015.)

**company-news (#38):** DONE — P1 shipped, Verifier PASS, PR #78 → develop. P2 browsing tracked in #79. (See AD-001..AD-008.)
