# finthesis-mvp

[![CI](https://github.com/Vascom1990/finthesis-mvp/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/Vascom1990/finthesis-mvp/actions/workflows/ci.yml)
[![E2E](https://github.com/Vascom1990/finthesis-mvp/actions/workflows/e2e.yml/badge.svg?branch=develop)](https://github.com/Vascom1990/finthesis-mvp/actions/workflows/e2e.yml)

MVP of a financial app. It's a single [TanStack Start](https://tanstack.com/start) app —
Vite + Nitro (Node preset) + [TanStack Router](https://tanstack.com/router) — written
end-to-end in TypeScript. It serves both the React SPA and the `/api/...` REST routes
same-origin from one long-lived Node process, fetching stock prices (`yahoo-finance2`),
SEC EDGAR filings/statements/sentiment, and Finnhub company news, and persisting them to
a Postgres database ([Neon](https://neon.tech/)) via Drizzle ORM. The UI is built from
vendored [shadcn/ui](https://ui.shadcn.com) components styled with Tailwind CSS v4;
charts use `recharts`, lazy-loaded to keep them out of the initial bundle.

---

## 1. Prerequisites

Install these once on your machine before doing anything else.

| Tool | Version | Notes / Download |
|------|---------|------------------|
| **Git** | any recent | https://git-scm.com/downloads |
| **Node.js** | 22.12+ (required by `yahoo-finance2`; Vite 8 requires 20.19+/22.12+) | https://nodejs.org/ — LTS is recommended |
| **pnpm** | 12+ | https://pnpm.io/installation |
| **A Postgres database** | — | This project expects a [Neon](https://neon.tech/) connection string, but any Postgres works. You need a `DATABASE_URL`. |

Verify the installs:

```bash
git --version
node --version
pnpm --version
```

---

## 2. Clone the project

```bash
git clone <repository-url>
cd finthesis-mvp
```

---

## 3. Install dependencies

```bash
pnpm install
```

---

## 4. Configure environment variables

`.env` at the repo root is committed and holds placeholder values only. Copy it to
`.env.local` (git-ignored, overrides `.env`) and fill in your real values:

**Windows (PowerShell):**
```powershell
copy .env .env.local
```
**macOS / Linux:**
```bash
cp .env .env.local
```

Then edit `.env.local` and set at least your real Postgres/Neon connection string:

```
DATABASE_URL=postgresql://<user>:<password>@<host>/<dbname>?sslmode=require
```
> Get this from your Neon dashboard → **Connection Details → Connection string**.
> `.env.local` is git-ignored, so your credentials are never committed.

Everything else in `.env` is optional — see [Configuration](#6-configuration) below.

---

## 5. Run it

```bash
pnpm dev
```

Vite prints a local URL (usually **http://localhost:3000**). Open it in your browser — the
dashboard fetches `AAPL` and every other panel from the same-origin `/api/...` routes served
by the same process.

Other useful commands:
```bash
pnpm build      # production build: tsc -b && vite build → .output/server/ (Nitro Node bundle)
pnpm start       # run the production build: node .output/server/index.mjs
pnpm preview     # preview the production build via Vite
pnpm lint         # ESLint
pnpm typecheck    # tsc -b (also runs as part of pnpm build)
```

### Deploying (build + start, no Docker)

`pnpm build` produces a self-contained Nitro Node-preset bundle at
`.output/server/index.mjs`. Deploy it as a long-lived Node process (Render/Railway/Fly/a VM)
by setting the env vars from `.env` in the process environment and running:

```bash
node .output/server/index.mjs
```

It answers a `/health` check with `200 {"status":"ok"}` once the pooled Neon connection is
ready. If `INGEST_ENABLED=true`, set it on **exactly one** running instance — the scheduler
is in-process and single-instance by design (see [Configuration](#6-configuration)).

---

## 6. Configuration

All configuration is env vars, validated at boot by `src/server/config.ts` (fails fast on a
missing `DATABASE_URL`). See `.env` for the full list and defaults:

- `DATABASE_URL` — required, Postgres/Neon connection string.
- `CORS_ORIGINS` — optional, only relevant for cross-origin consumers (same-origin `/api/...`
  calls from the bundled SPA don't need it).
- `FINNHUB_API_KEY`, `COINGECKO_API_KEY` — optional provider keys; a missing key just leaves
  that provider unconfigured.
- `SEC_EDGAR_USER_AGENT` — a descriptive User-Agent SEC EDGAR requires, e.g.
  `"finthesis you@example.com"`.
- `INGEST_ENABLED`, `INGEST_INTERVAL_MINUTES`, `TRACKED_TICKERS` — scheduled background
  ingestion (`node-cron`, off by default). Enable on exactly one running instance.

---

## 7. Running the tests

```bash
pnpm test           # Vitest — server + frontend unit/integration suites
pnpm run test:watch # re-run on change during development
pnpm run test:e2e   # Playwright e2e (spins up the dev server itself; needs a real DATABASE_URL)
```

---

## 8. Legacy version

A historical two-part Python/FastAPI + React/Vite version of this app existed before the
TanStack Start migration. It's preserved at the `pre-migration` git tag for reference (not
in the working tree):

```bash
git checkout pre-migration          # detached HEAD, browse the old app
git switch -c old-app pre-migration # or check it out onto its own branch
```

---

## 9. Troubleshooting

- **Errors about `DATABASE_URL` / boot failure:** the `.env.local` file is missing, in the
  wrong folder (it must be at the repo root), or the connection string is invalid.
- **Vite refuses to start / engine warning:** your Node.js is too old. Upgrade to Node 22.12+.
- **`pnpm run test:e2e` fails to reach live data:** it hits real Yahoo/SEC EDGAR/Finnhub — a
  transient upstream outage or rate limit can fail a run; retry. See `e2e/README.md`.
