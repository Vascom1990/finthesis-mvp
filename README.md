# finthesis-mvp

MVP of a financial app. It has two parts:

- **backend/** — a [FastAPI](https://fastapi.tiangolo.com/) API (Python) that fetches stock prices with `yfinance` and stores them in a Postgres database ([Neon](https://neon.tech/)).
- **frontend/** — a [React](https://react.dev/) + [Vite](https://vite.dev/) single-page app written in TypeScript, built with [shadcn/ui](https://ui.shadcn.com) + Tailwind CSS and charting prices with `recharts`.

---

## 1. Prerequisites

Install these once on your machine before doing anything else.

| Tool | Version | Notes / Download |
|------|---------|------------------|
| **Git** | any recent | https://git-scm.com/downloads |
| **Python** | 3.11+ (project was built with 3.14) | https://www.python.org/downloads/ — on Windows, tick **"Add Python to PATH"** during install |
| **Node.js** | 20.19+ or 22.12+ (Vite 8 requires this) | https://nodejs.org/ — LTS is recommended; includes `npm` |
| **A Postgres database** | — | This project expects a [Neon](https://neon.tech/) connection string, but any Postgres works. You need a `DATABASE_URL`. |

Verify the installs:

```bash
git --version
python --version    # if that fails on Windows, try: py --version
node --version
npm --version
```

---

## 2. Clone the project

```bash
git clone <repository-url>
cd finthesis-mvp
```

---

## ⚡ Automated setup (recommended)

Instead of doing steps 3 and 4 by hand, run the setup script from the project root. It will
(best-effort) install missing system tools, create the Python venv, install all backend and
frontend dependencies, and scaffold `backend/.env`.

**Windows (PowerShell):**
```powershell
.\setup.ps1
```
> If PowerShell blocks it, run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
> System tools (Python/Node/Git) are installed via **winget** if missing — you may need to
> reopen the terminal afterwards so PATH updates, then re-run the script.

**macOS / Linux:**
```bash
bash setup.sh
```
> System tools are installed via **Homebrew** (macOS) or **apt** (Debian/Ubuntu) if missing.

**The one thing the script can't do for you:** paste your real database credentials. After it
finishes, edit `backend/.env` and set your `DATABASE_URL`, then jump to
[section 5 — running it](#5-quick-reference--running-it-after-setup).

The manual steps below (sections 3 & 4) are still available if you prefer to do it yourself or
if the script fails.

---

## 3. Backend setup (FastAPI)

All commands below are run from the `backend/` folder.

```bash
cd backend
```

### 3.1 Create and activate a virtual environment

**Windows (PowerShell):**
```powershell
python -m venv venv
venv\Scripts\activate
```
> If PowerShell blocks the activation script, run once:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

**Windows (cmd):**
```cmd
python -m venv venv
venv\Scripts\activate.bat
```

**macOS / Linux:**
```bash
python3 -m venv venv
source venv/bin/activate
```

Your prompt should now be prefixed with `(venv)`.

### 3.2 Install Python dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

This installs: `fastapi`, `uvicorn`, `yfinance`, `python-dotenv`, `sqlalchemy`, `psycopg2-binary`.

### 3.3 Configure environment variables

The backend reads a `DATABASE_URL` from a `.env` file. Copy the example and fill in your value:

**Windows (PowerShell):**
```powershell
copy .env.example .env
```
**macOS / Linux:**
```bash
cp .env.example .env
```

Then edit `backend/.env` and set your real Postgres/Neon connection string:

```
DATABASE_URL=postgresql://<user>:<password>@<host>/<dbname>?sslmode=require
```
> Get this from your Neon dashboard → **Connection Details → Connection string**.
> `.env` is git-ignored, so your credentials are never committed.

### 3.4 Run the backend

```bash
uvicorn main:app --reload
```

The API is now at **http://127.0.0.1:8000**.
Test it: open http://127.0.0.1:8000/api/price/AAPL — you should get JSON with the price.
Interactive API docs: http://127.0.0.1:8000/docs

Leave this terminal running.

---

## 4. Frontend setup (React + Vite)

Open a **second terminal** (keep the backend running) and go to the `frontend/` folder.

```bash
cd frontend
```

### 4.1 Install Node dependencies

```bash
npm install
```

### 4.2 Configure environment variables

The frontend reads the backend API base URL from a Vite env var `VITE_API_URL`. Copy the
example and adjust it only if your backend runs on a different host/port:

**Windows (PowerShell):**
```powershell
copy .env.example .env
```
**macOS / Linux:**
```bash
cp .env.example .env
```

`frontend/.env` then contains:

```
VITE_API_URL=http://127.0.0.1:8000
```
> `.env` is git-ignored. If it's missing, the app falls back to `http://127.0.0.1:8000`.
> Vite only reads env vars at startup, so restart `npm run dev` after changing `.env`.

### 4.3 Run the frontend

```bash
npm run dev
```

Vite prints a local URL (usually **http://localhost:5173**). Open it in your browser.
The page fetches `AAPL` from the backend at `VITE_API_URL` and draws the chart.

---

## 5. Quick reference — running it after setup

Once everything is installed, you only need two terminals:

**Terminal 1 — backend:**
```bash
cd backend
venv\Scripts\activate        # macOS/Linux: source venv/bin/activate
uvicorn main:app --reload
```

**Terminal 2 — frontend:**
```bash
cd frontend
npm run dev
```

Other useful frontend commands:
```bash
npm run build      # production build into dist/
npm run preview    # preview the production build
npm run lint       # run ESLint
```

---

## 5.1 Running the tests

**Backend** (from `backend/`, venv activated) — first install the dev/test deps once:
```bash
pip install -r requirements-dev.txt   # pytest + httpx
pytest                                 # run the suite
```
The tests mock `yfinance` and don't touch the database, so no `DATABASE_URL` or network is needed.

**Frontend** (from `frontend/`):
```bash
npm test           # run the Vitest suite once
npm run test:watch # re-run on change during development
```

---

## 6. Troubleshooting

- **`python` not found (Windows):** use `py` instead, or reinstall Python with "Add to PATH" checked.
- **PowerShell won't activate venv:** run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then reopen the terminal.
- **`psycopg2` fails to install:** make sure you're using `psycopg2-binary` (already in `requirements.txt`). Upgrade pip first: `python -m pip install --upgrade pip`.
- **Backend errors about `DATABASE_URL` / `None`:** the `.env` file is missing or in the wrong folder. It must be at `backend/.env`.
- **Frontend shows "Could not connect to the backend":** the backend isn't running, or it's not on `http://127.0.0.1:8000`.
- **Vite refuses to start / engine warning:** your Node.js is too old. Upgrade to Node 20.19+ or 22.12+.
