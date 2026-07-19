# CLAUDE.md

Guidance for Claude Code (and any AI assistant) working in this repository. Keep this file
up to date as the project evolves — it is the shared context both developers rely on.

## Project overview

**finthesis-mvp** is an MVP financial app with two parts:

- **`backend/`** — a [FastAPI](https://fastapi.tiangolo.com/) API (Python). Fetches stock
  prices via `yfinance` and persists them to a Postgres database (Neon) using SQLAlchemy.
  Entry point: `backend/main.py`.
- **`frontend/`** — a [React](https://react.dev/) 19 + [Vite](https://vite.dev/) SPA.
  Charts prices with `lightweight-charts`, calls the backend with `axios`.
  Entry point: `frontend/src/App.jsx`.

## Tech stack

- Python 3.11+ (developed on 3.14), FastAPI, Uvicorn, SQLAlchemy, psycopg2, yfinance, python-dotenv
- Node 20.19+/22.12+, React 19, Vite 8, axios, lightweight-charts, ESLint
- Database: Postgres (Neon), configured via `DATABASE_URL`

## Commands

```bash
# Backend (from backend/, venv activated)
uvicorn main:app --reload          # run API at http://127.0.0.1:8000  (docs at /docs)

# Frontend (from frontend/)
npm run dev                        # dev server, usually http://localhost:5173
npm run build                      # production build
npm run lint                       # ESLint
npm run preview                    # preview production build

# First-time setup on a fresh clone
.\setup.ps1        # Windows (PowerShell)
bash setup.sh      # macOS / Linux
```

## Configuration

- Backend reads `DATABASE_URL` from `backend/.env` (see `backend/.env.example`).
- `.env` files are git-ignored — never commit secrets.

## Conventions

- **Read `CONTRIBUTING.md` before proposing git operations.** This project uses **Git Flow**:
  never commit to `prod` or `develop` directly; create `feature/*` branches off `develop` and
  open PRs. Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, ...).
- When adding a required env var, update the corresponding `.env.example`.
- Frontend: keep lint clean (`npm run lint`). Backend: follow PEP 8.

## Known rough edges / TODO

- The backend API base URL is currently **hard-coded** in `frontend/src/App.jsx`
  (`http://127.0.0.1:8000`). Should move to a Vite env var (`VITE_API_URL`).
- No automated tests yet.
- Dependencies in `backend/requirements.txt` are unpinned.

## Notes for the assistant

- Platform is Windows; the primary shell is PowerShell. Prefer cross-platform guidance where possible.
- Don't run destructive git commands or push without being asked.
