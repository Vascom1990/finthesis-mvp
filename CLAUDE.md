# CLAUDE.md

Guidance for Claude Code (and any AI assistant) working in this repository. Keep this file
up to date as the project evolves — it is the shared context both developers rely on.

## Project overview

**finthesis-mvp** is an MVP financial app, a single [TanStack Start](https://tanstack.com/start)
app (Vite + Nitro Node preset + TanStack Router) written end-to-end in TypeScript, deployed as
one long-lived Node process. It fetches stock prices/history/dividends/search/overview via
`yahoo-finance2`, SEC EDGAR filings/statements/filing-sentiment via `fetch` + `cheerio`, and
Finnhub company news via `fetch`, and persists cached data to a Postgres database (Neon) using
Drizzle ORM. The React 19 SPA (TanStack Router file-based routes) is built from vendored
[shadcn/ui](https://ui.shadcn.com) components styled with Tailwind CSS v4; charts use
`recharts`, `React.lazy`-loaded to stay out of the initial bundle. The SPA calls `/api/...`
same-origin — no CORS, no axios base-URL plumbing.

- Server domain logic (providers, store, sentiment, config, ingestion): `src/server/`
- API routes (`/api/...`): `src/routes/api/`
- Frontend feature panels: `src/features/<feature>/`
- Nitro startup plugin (node-cron ingestion): `server/plugins/`
- Entry points: `src/routes/__root.tsx` (SPA shell), `src/routes/index.tsx` (dashboard)

## Tech stack

- Node 22.12+, TypeScript, TanStack Start (Vite + Nitro Node preset), TanStack Router
- React 19, Tailwind CSS v4, shadcn/ui (Radix primitives), recharts
- Drizzle ORM over `pg` (pooled connection), zod (env validation + response schemas)
- `yahoo-finance2`, `cheerio` (SEC EDGAR HTML→text), `node-cron` (scheduled ingestion)
- Vitest (unit/integration, jsdom for frontend), Playwright (e2e), oxlint, oxfmt
- Database: Postgres (Neon), configured via `DATABASE_URL`

## Commands

```bash
pnpm install                        # install dependencies

pnpm dev                        # dev server, usually http://localhost:3000
pnpm build                      # tsc -b && vite build → Nitro Node bundle at .output/server/
pnpm start                      # run the production build: node .output/server/index.mjs
pnpm preview                    # preview the production build via Vite
pnpm lint                       # oxlint
pnpm format                     # oxfmt --write (src/, e2e/, root TS configs — see .oxfmtrc.json)
pnpm run format:check               # oxfmt --check, run in CI
pnpm typecheck                  # tsc --build (also runs as part of pnpm build)
pnpm test                           # Vitest suite (pnpm run test:watch to watch)
pnpm run test:e2e                   # Playwright e2e (providers mocked, MOCK_PROVIDERS=true), runs in CI (spins up the dev server itself; needs a real DATABASE_URL)
pnpm run test:live                  # Vitest suite against real Yahoo/SEC EDGAR/Finnhub — not run in CI, needs real credentials in .env.local

# First-time setup on a fresh clone
cp .env .env.local                 # macOS/Linux; Windows: copy .env .env.local
# then edit .env.local and set DATABASE_URL
pnpm install && pnpm dev
```

## Configuration

- Config is centralized in `src/server/config.ts` (zod-validated, reads all env vars, incl.
  optional provider API keys) — import `import { settings } from '@/server/config'`; never
  read env vars ad hoc. Fails fast at boot on a missing `DATABASE_URL`.
- Data sources live in `src/server/providers/` — one module per source (`yahooFinance.ts`,
  `secEdgar.ts`, `finnhub.ts`), isolated so a broken source degrades one feature, not the app.
  Providers are best-effort (failures degrade to the absent sentinel, never throw). Add a new
  provider module as its feature ticket lands.
- Fetched data is cached in one normalized table via `src/server/store.ts`
  (`symbol, source, as_of, payload_type, data{}`), race-safe upserted by `(symbol, payload_type)`
  via Drizzle's `insert().onConflictDoUpdate()`, so no vendor JSON shape leaks to the frontend.
  Schema + pooled `pg` client: `src/server/db.ts`.
- Background ingestion lives in `src/server/ingestion.ts`, scheduled by a Nitro startup plugin
  (`server/plugins/ingestion.ts`) using `node-cron`. It's off unless `INGEST_ENABLED=true`, so
  dev/tests never hit providers on a timer. The scheduler runs **in-process** with
  `noOverlap: true`, so enable it in exactly one running instance — multiple instances would
  each start the batch and multiply provider calls, defeating the rate-limit goal.
- The app reads `DATABASE_URL` (and provider keys) from `.env` (committed, placeholder
  values) and `.env.local` (git-ignored, real values — overrides `.env`; Nitro loads both).
- Never commit secrets: real values only ever go in `.env.local`.

## Conventions

- **Read `CONTRIBUTING.md` before proposing git operations.** This project uses **Git Flow**:
  never commit to `prod` or `develop` directly; create `feature/*` branches off `develop` and
  open PRs. Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, ...).
- When adding a required env var, add it (with a placeholder value) to `.env`.
- Keep lint clean (`pnpm run lint`), types clean (`pnpm run typecheck`) and tests green
  (`pnpm test`, `pnpm run test:e2e`).
- Two test layers, and they are not interchangeable: Vitest (jsdom) for hook logic, component
  contracts, and server-side unit/integration suites (providers, store, routes — providers +
  DB mocked); Playwright (`e2e/`) for anything that needs a real browser — layout, paint,
  code-splitting, UI/data interaction. jsdom reports every element as 0×0, so a chart can
  pass a unit test while rendering nothing.
  - Playwright (`e2e/*.spec.ts`) always runs against providers swapped for deterministic
    fixtures (`MOCK_PROVIDERS=true` — `src/server/mock-data/`); no live network needed, so
    it runs in CI on every PR. It asserts only structure and behaviour (never a specific
    price or figure); exact-value coverage for provider data lives in Vitest component
    tests instead (`src/features/<feature>/*.test.tsx`, using `zocker`-generated
    schema-valid fixtures from `src/server/schemas.ts`). Real-upstream-provider coverage
    (does the real fetch + cheerio-parsing + schema-validation pipeline still hold up) is a
    separate Vitest suite, `src/server/providers/*.live.test.ts` (`pnpm run test:live`) — not
    run in CI, needs real credentials. See `e2e/README.md`.
- Frontend is organised **by feature**: `src/features/<feature>/` holds that panel's
  component, its `use<Feature>` hook, its `api.ts` (that endpoint **and** its response
  types) and their tests. Shared pieces live in `src/components/` (presentational),
  `src/hooks/`, and `src/lib/` (`http.ts` for the same-origin `/api/...` base + error mapping,
  `utils.ts`). Add a new panel as a new feature folder, not as more files in `src/`.
- Charts are `React.lazy`-loaded behind `Suspense` so Recharts stays out of the initial
  bundle. Keep new chart code in its own module or it lands back in the main chunk.
- Import across folders with the `@/` alias (`@/lib/http`, `@/server/config`); keep imports
  *within* a feature relative (`./useOverview`).
- **Don't hand-edit `src/components/ui/`** — those are vendored shadcn/ui components,
  re-synced with `pnpm dlx shadcn@latest add <name> --overwrite`. Wrap them (see
  `src/components/Panel.tsx`) rather than modifying them in place.
- Colour lives only in `src/index.css` as CSS variables; components reference it through
  Tailwind tokens (`bg-card`, `text-muted-foreground`) and charts through their `ChartConfig`.
  Don't reintroduce a parallel JS palette.
- API response shapes are defined once as zod schemas in `src/server/schemas.ts`;
  `ApiError`/`withApiErrors` in `src/server/http-errors.ts` map failures to the right status
  code (404/422/502/200-empty per route).
- **Read `docs/bug-patterns.md` before adding an API route, a feature panel, or a provider
  seam.** It records the mistakes this codebase has shipped into review more than once —
  each of them type-checks and keeps the tests green, so nothing catches them automatically.
- **Follow the installed best-practices skills when writing or refactoring code**, so the
  codebase keeps a consistent, sound architecture. Consult the skill(s) matching the stack
  you're touching before writing non-trivial code, and run a `best-practices-review` pass on
  substantive changes:
  - API design: `api-design-principles`; DB (Neon/Postgres): `neon-postgres`
  - Frontend (React): `vercel-react-best-practices`; build tooling (Vite): `vite`

## Known rough edges / TODO

- Test coverage is intentionally thin outside the ported suites; expand it as features grow.
- Symbol search uses Yahoo (via `yahoo-finance2`), which omits long-tail/new cryptos;
  CoinGecko support is planned (issue #43).
- `node-cron` has no native "every N minutes" trigger (unlike APScheduler's `interval`
  trigger); `src/server/ingestion.ts`'s `intervalToCronExpression` maps minutes to the closest
  cron pattern.
- Client-side data fetching (`src/hooks/useResource.ts` and its callers in
  `src/features/*/use*.ts`) is still hand-rolled `useEffect`/`useState`, not yet re-architected
  around TanStack Router loaders / TanStack Query. Deliberate deferral — convert feature-by-feature
  rather than as one big-bang change.

## Notes for the assistant

- Platform is Windows; Claude Code's Bash tool runs Git Bash (POSIX sh), not PowerShell/cmd.exe
  — use Unix shell syntax (`/dev/null`, forward slashes, `$VAR`). Prefer cross-platform
  guidance where possible.
- Don't run destructive git commands or push without being asked.
- **Running tests as an agent:** use `pnpm run test:agent` / `pnpm run test:e2e:agent`
  instead of `pnpm test` / `pnpm run test:e2e` — same test run, far less terminal output.
  - `test:agent` = `vitest run --reporter=agent --reporter=html`. Vitest's built-in `agent`
    reporter prints only failed tests and their errors (passing-test output and the summary
    table are suppressed); the second `--reporter=html` is required alongside it — a bare
    `--reporter=agent` replaces this repo's configured reporters entirely, so without it no
    HTML report is written for that run. (Vitest auto-uses the `agent` reporter by default
    when it detects an AI agent and *no* `reporters` are configured — moot here since
    `vite.config.ts` configures `['default', 'junit', 'html']` for humans/CI.)
  - `test:e2e:agent` = `playwright test e2e --reporter=line,html`. Playwright has no
    reporter built for agents (unlike Vitest); `line` (one line per test) is its most
    concise built-in option. `--reporter` replaces playwright.config.ts's configured
    reporters, so `html` must be listed alongside `line` or no report is written.
  - Both still produce their full native report (`test-results/html/`,
    `playwright-report/`) — read those for actual failure detail (stack traces, DOM diffs,
    screenshots) instead of re-running with the default reporter.
