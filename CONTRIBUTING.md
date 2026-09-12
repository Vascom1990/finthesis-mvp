# Contributing to finthesis-mvp

This is a 2-developer project. These conventions exist so we can each work
**autonomously** without stepping on each other's toes. Read this once; refer back as needed.

---

## 1. Branching model — Git Flow

We use **Git Flow**. There are two permanent branches:

| Branch | Purpose | Who commits directly |
|--------|---------|----------------------|
| `prod` | Production-ready code only. Every commit here is a "release". | Nobody (only merges from `release/*` or `hotfix/*`) |
| `develop` | Integration branch. The latest delivered development changes. | Nobody directly — via merged `feature/*` PRs |

And short-lived supporting branches:

| Prefix | Branches off | Merges back into | Example |
|--------|--------------|------------------|---------|
| `feature/` | `develop` | `develop` | `feature/price-history-chart` |
| `release/` | `develop` | `prod` **and** `develop` | `release/0.1.0` |
| `hotfix/`  | `prod`    | `prod` **and** `develop` | `hotfix/cors-crash` |

**Golden rule: never push directly to `prod` or `develop`. Everything goes through a Pull Request that the *other* developer reviews.**

### Day-to-day: working on a feature

```bash
# 1. Start from an up-to-date develop
git checkout develop
git pull

# 2. Create your feature branch
git checkout -b feature/short-description

# 3. Work, committing as you go (see commit conventions below)
git add .
git commit -m "feat: add price history endpoint"

# 4. Push and open a PR against `develop`
git push -u origin feature/short-description
# then open the PR on GitHub, targeting `develop`
```

### Cutting a release (when develop is ready to ship)

```bash
git checkout develop && git pull
git checkout -b release/0.1.0
# bump version, final testing, small fixes
# open PR: release/0.1.0 -> prod   (and merge back to develop too)
# tag prod after merge:
git tag -a v0.1.0 -m "Release 0.1.0" && git push origin v0.1.0
```

### Hotfix (urgent bug in production)

```bash
git checkout prod && git pull
git checkout -b hotfix/short-description
# fix, then PR into BOTH prod and develop
```

---

## 2. Commit messages — Conventional Commits

Format: `type: short summary in the imperative`

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `style`.

```
feat: add /api/history/{ticker} endpoint
fix: handle empty yfinance response without crashing
docs: document DATABASE_URL setup in README
chore: pin backend dependency versions
```

Keep the summary under ~72 chars. Prefer a single-line commit message; add a blank
line + body only if there's a *why* that isn't obvious from the diff.

---

## 3. Pull Requests

- **Target `develop`** (unless it's a `release`/`hotfix`).
- Keep PRs small and focused — easier to review, fewer conflicts.
- Fill in the PR template (it appears automatically).
- **Requires 1 approval from the other developer** before merging.
- Link the issue it closes: put `Closes #12` in the description.
- Prefer **"Squash and merge"** to keep history clean.
- Delete the branch after merging.

---

## 4. Issues / Tasks

All work starts as a GitHub Issue. A good issue is one the other person could pick up
**without asking you anything**. Use the issue templates. Every task needs:

- A clear title
- Context / why
- **Acceptance criteria** ("Done when…")

---

## 5. Running the project

Full instructions are in the [README](README.md). TL;DR — one process, one terminal:

```bash
pnpm install
cp .env .env.local   # set DATABASE_URL
pnpm dev
```

---

## 6. Secrets & config

- **Never commit secrets.** `.env.local` is git-ignored; `.env` is committed and holds
  placeholders only.
- The app needs `DATABASE_URL`, set in `.env.local` — see `.env` for the full list.
- When you add a new required env var, **also add it (with a placeholder) to `.env`** so
  the other dev knows it exists.

---

## 7. Code style

- Run `pnpm run lint` and `pnpm run typecheck` before pushing; fix warnings.
- Match the style of the surrounding code.

## 8. Tests

Run the tests before opening a PR; add or update tests for the behaviour you change.

```bash
pnpm test            # Vitest (pnpm run test:watch during development)
pnpm run test:e2e    # Playwright (needs the app's DATABASE_URL; see e2e/README.md)
```
