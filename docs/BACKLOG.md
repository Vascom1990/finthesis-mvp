# Starter backlog

A set of well-scoped tasks to kick off the project. Each is written so either developer can
pick it up autonomously. Copy these into GitHub Issues (or run `gh issue create` — see the
note at the bottom), then track them on a GitHub Projects board.

Suggested columns for the board: **Backlog → Ready → In Progress → In Review → Done**.

Legend: 🟢 good first task · 🔵 core feature · ⚙️ infra/quality

---

## 🟢 1. Move the backend URL out of the frontend code

**Why:** `frontend/src/App.jsx` hard-codes `http://127.0.0.1:8000`. This breaks on other
machines/environments and causes needless merge conflicts.

**Acceptance criteria**
- [ ] Frontend reads the API base URL from a Vite env var `VITE_API_URL`.
- [ ] `frontend/.env.example` created documenting `VITE_API_URL=http://127.0.0.1:8000`.
- [ ] App still loads and fetches the price with the env var set.
- [ ] README updated to mention `frontend/.env`.

---

## ⚙️ 2. Pin backend dependency versions

**Why:** `backend/requirements.txt` is unpinned, so two machines can get different versions.

**Acceptance criteria**
- [ ] `requirements.txt` lists pinned versions (e.g. from `pip freeze`), or a `requirements.lock`.
- [ ] A fresh `pip install -r requirements.txt` in a clean venv still runs the app.

---

## 🔵 3. Add a historical prices endpoint

**Why:** The chart currently plots a single point. We need real history to draw a line.

**Acceptance criteria**
- [ ] New endpoint `GET /api/history/{ticker}?period=1mo` returns a list of `{ time, value }`.
- [ ] Uses `yfinance` history; handles unknown ticker gracefully (clear error, no 500).
- [ ] Documented in `/docs` (FastAPI auto-docs) and testable via browser.

**Technical notes:** see `backend/main.py` `get_price` for the existing yfinance pattern.

---

## 🔵 4. Render the historical chart on the frontend

**Depends on:** #3

**Acceptance criteria**
- [ ] Frontend calls `/api/history/{ticker}` and plots the full series with `lightweight-charts`.
- [ ] Loading and error states are handled (no blank screen on failure).

---

## 🔵 5. Ticker search input

**Why:** The app is hard-coded to `AAPL`. Users should choose the stock.

**Acceptance criteria**
- [ ] An input + button lets the user enter a ticker and load its data.
- [ ] Invalid tickers show a friendly message.
- [ ] Empty input is handled.

---

## ⚙️ 6. Add basic automated tests

**Why:** A safety net so we can refactor without fear.

**Acceptance criteria**
- [ ] Backend: `pytest` set up with at least one test for an endpoint (mock yfinance).
- [ ] Frontend: a smoke test (e.g. Vitest + React Testing Library) that the app renders.
- [ ] Documented how to run tests in README/CONTRIBUTING.

---

## ⚙️ 7. Continuous Integration (GitHub Actions)

**Why:** Automatically check every PR so `develop`/`main` stay healthy.

**Acceptance criteria**
- [ ] A workflow runs on PRs to `develop`/`main`.
- [ ] It installs deps, runs backend tests and `npm run lint` (+ frontend tests once they exist).
- [ ] A failing check blocks the merge.

---

## ⚙️ 8. Set up branch protection

**Why:** Enforce the Git Flow rules from CONTRIBUTING.md.

**Acceptance criteria**
- [ ] `main` and `develop` require a PR + 1 approval before merge (GitHub → Settings → Branches).
- [ ] Direct pushes to `main`/`develop` are blocked.
- [ ] (Once #7 exists) required status checks must pass before merge.

---

### Bulk-creating these as issues

If you install the GitHub CLI (`winget install GitHub.cli`) and run `gh auth login`, you can
create issues quickly, e.g.:

```bash
gh issue create --title "feat: move backend URL to VITE_API_URL" --body "See docs/BACKLOG.md #1"
```
