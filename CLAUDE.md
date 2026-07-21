# CLAUDE.md

Guidance for Claude Code (and any AI assistant) working in this repository. Keep this file
up to date as the project evolves — it is the shared context both developers rely on.

## Project overview

**finthesis-mvp** is an MVP financial app with two parts:

- **`backend/`** — a [FastAPI](https://fastapi.tiangolo.com/) API (Python). Fetches stock
  prices via `yfinance` and persists them to a Postgres database (Neon) using SQLAlchemy.
  Entry point: `backend/main.py`.
- **`frontend/`** — a [React](https://react.dev/) 19 + [Vite](https://vite.dev/) SPA.
  Written in TypeScript. UI is built from vendored [shadcn/ui](https://ui.shadcn.com)
  components styled with Tailwind CSS v4; charts use `recharts` via shadcn's chart
  wrapper. Calls the backend with `axios`.
  Entry point: `frontend/src/App.tsx`.

## Tech stack

- Python 3.11+ (developed on 3.14), FastAPI, Uvicorn, SQLAlchemy, psycopg2, yfinance, python-dotenv
- Node 20.19+/22.12+, TypeScript, React 19, Vite 8, Tailwind CSS v4, shadcn/ui
  (Radix primitives), recharts, axios, ESLint
- Database: Postgres (Neon), configured via `DATABASE_URL`

## Commands

```bash
# Backend (from backend/, venv activated)
uvicorn main:app --reload          # run API at http://127.0.0.1:8000  (docs at /docs)

# Backend tests (from backend/, venv activated)
pip install -r requirements-dev.txt   # one-time: pytest + httpx
pytest                                # mocks yfinance; no DB/network needed

# Frontend (from frontend/)
npm run dev                        # dev server, usually http://localhost:5173
npm run build                      # production build
npm run lint                       # ESLint
npm run typecheck                  # tsc --build (also runs as part of npm run build)
npm run preview                    # preview production build
npm test                           # Vitest suite (npm run test:watch to watch)
npm run test:e2e                   # Playwright E2E (needs the backend running)

# First-time setup on a fresh clone
.\setup.ps1        # Windows (PowerShell)
bash setup.sh      # macOS / Linux
```

## Configuration

- Config is centralized in `backend/config.py` (reads all env vars, incl. optional
  provider API keys) — import `from config import settings`; never read env vars ad hoc.
- Data sources live in `backend/providers/` — one module per source, isolated so a
  broken source degrades one feature, not the app. `yfinance_client` is best-effort
  (failures logged, never raised). Add a new provider module as its feature ticket lands.
- Fetched data is cached in one normalized table via `backend/store.py`
  (`symbol, source, as_of, payload_type, data{}`), upserted by `(symbol, payload_type)`,
  so no vendor JSON shape leaks to the frontend. DB setup lives in `backend/db.py`.
- Background ingestion lives in `backend/ingestion.py` (one job per source; APScheduler).
  It's off unless `INGEST_ENABLED=true`, so dev/tests never hit providers on a timer.
  The scheduler runs **in-process**, so enable it in exactly one process (a single
  API worker or a dedicated instance) — multiple workers would each start the batch
  and multiply provider calls, defeating the rate-limit goal.
- Backend reads `DATABASE_URL` (and provider keys) from `backend/.env` (see `backend/.env.example`).
- `.env` files are git-ignored — never commit secrets.

## Conventions

- **Read `CONTRIBUTING.md` before proposing git operations.** This project uses **Git Flow**:
  never commit to `prod` or `develop` directly; create `feature/*` branches off `develop` and
  open PRs. Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, ...).
- When adding a required env var, update the corresponding `.env.example`.
- Frontend: keep lint clean (`npm run lint`), types clean (`npm run typecheck`) and tests
  green (`npm test`). Backend: follow PEP 8 and keep `pytest` green.
- Two frontend test layers, and they are not interchangeable: Vitest (jsdom) for hook
  logic and component contracts, Playwright (`frontend/e2e/`) for anything that needs a
  real browser — layout, paint, code-splitting, and the live backend. jsdom reports every
  element as 0×0, so a chart can pass a unit test while rendering nothing. E2E runs
  against the real API by design; assert on structure and behaviour, never on market
  values. See `frontend/e2e/README.md`.
- Frontend is organised **by feature**: `src/features/<feature>/` holds that panel's
  component, its `use<Feature>` hook, its `api.ts` (that endpoint **and** its response
  types) and their tests. Shared pieces live in `src/components/` (presentational),
  `src/hooks/`, and `src/lib/` (`http.ts` for base URL + error mapping, `utils.ts`).
  Add a new panel as a new feature folder, not as more files in `src/`.
- Charts are `React.lazy`-loaded behind `Suspense` so Recharts stays out of the initial
  bundle. Keep new chart code in its own module or it lands back in the main chunk.
- Import across folders with the `@/` alias (`@/lib/http`); keep imports *within* a
  feature relative (`./useOverview`).
- **Don't hand-edit `frontend/src/components/ui/`** — those are vendored shadcn/ui
  components, re-synced with `npx shadcn@latest add <name> --overwrite`. Wrap them
  (see `src/components/Panel.tsx`) rather than modifying them in place.
- Colour lives only in `frontend/src/index.css` as CSS variables; components reference
  it through Tailwind tokens (`bg-card`, `text-muted-foreground`) and charts through
  their `ChartConfig`. Don't reintroduce a parallel JS palette.
- **Follow the installed best-practices skills when writing or refactoring code**, so the
  codebase keeps a consistent, sound architecture. Consult the skill(s) matching the stack
  you're touching before writing non-trivial code, and run a `best-practices-review` pass on
  substantive changes:
  - Backend (FastAPI): `fastapi`; API design: `api-design-principles`; DB (Neon/Postgres): `neon-postgres`
  - Frontend (React): `vercel-react-best-practices`; build tooling (Vite): `vite`

## Known rough edges / TODO

- Test coverage is intentionally thin (one backend suite + one frontend smoke test);
  expand it as features grow.
- Symbol search uses Yahoo (via `yfinance`), which omits long-tail/new cryptos;
  CoinGecko support is planned (issue #43).

## Notes for the assistant

- Platform is Windows; the primary shell is PowerShell. Prefer cross-platform guidance where possible.
- Don't run destructive git commands or push without being asked.
