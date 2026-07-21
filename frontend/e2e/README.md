# End-to-end tests

Playwright tests that drive the app in a real Chromium browser.

## Why these exist alongside the Vitest suite

The Vitest tests run in jsdom, which has no layout engine and never paints. They prove
components mount with the right props; they cannot prove the app *works* in a browser.

The gap is not theoretical. Setting the price chart's container to `h-0` — so it renders
nothing a user could see — leaves all 60 unit tests green, and fails
`smoke.spec.ts › both lazy-loaded charts paint a non-empty SVG`. Recharts measures its
container to decide what to draw, and jsdom reports every element as 0×0.

So the split is:

- **Vitest** — hook logic, state transitions, error mapping, component contracts.
- **Playwright** — that it renders, paints, lays out, and talks to the real backend.

## Running them

Both servers must be reachable. The API is *not* started for you (it needs the venv and a
`DATABASE_URL`); the Vite dev server is started automatically if it isn't already running.

```bash
# 1. backend, from backend/ with the venv activated
uvicorn main:app --reload

# 2. e2e, from frontend/
npm run test:e2e          # headless
npm run test:e2e:ui       # interactive runner
npx playwright test e2e/statements.spec.ts   # one file
```

First run on a machine needs the browser and its system libraries:

```bash
npx playwright install --with-deps chromium   # --with-deps needs root on Linux
```

On WSL that is usually not enough on its own — WSL images ship without the libraries the
browser links against. See [Installing Playwright on WSL](../../docs/playwright-wsl-setup.md),
which covers both the sudo path and a no-root workaround.

## Real backend, not fixtures

These tests hit the live API. That is deliberate: the annual/quarterly toggle was once
reported as broken when it was not — a stub was returning identical data for both periods,
so a working toggle looked like a broken one. Only real data distinguishes them.

The cost is that assertions must not depend on values that move. They assert on
**structure and behaviour** (a row named `Revenue` exists, the columns changed, an SVG has
non-zero geometry), never on a price or a specific figure. `search.spec.ts` reads the top
suggestion out of the DOM rather than assuming a symbol, because Yahoo's ranking shifts —
a search for `MSF` leads with a futures contract, not `MSFT`.

`resilience.spec.ts` is the one place `page.route` is used, and it injects **failures**,
not data: a healthy backend cannot be asked to return a 503 on cue, and those error paths
would otherwise never be exercised.

## Gotchas worth knowing

- **StrictMode double-invokes effects in dev**, so every request fires twice. A route rule
  of "fail the first request" lets the duplicate succeed and clears the error before it can
  be asserted. Key failure injection on the **symbol in the URL** instead.
- **Typing opens the suggestion dropdown**, so `Enter` selects the highlighted option
  rather than submitting the typed text. `loadTicker()` presses `Escape` first.
- **Three tables are on the page** (statements, dividends, filings). Use
  `statementsTable()` from `helpers.ts` rather than an unscoped `getByRole('table')`.
- **Filing sentiment keeps loading after the panels settle** — `waitForPanelsLoaded()`
  only waits for the panels' own requests, and scoring fires one SEC request per filing
  after that. `filings.spec.ts` waits for a cell to leave `…` (with a longer timeout) and
  accepts a badge *or* `n/a`: whether a given filing's text can be scored depends on SEC,
  so pinning an outcome would be flaky.
