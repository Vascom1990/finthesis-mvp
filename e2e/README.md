# End-to-end tests

Playwright tests that drive the app in a real Chromium browser.

## Why these exist alongside the Vitest suite

The Vitest tests run in jsdom, which has no layout engine and never paints. They prove
components mount with the right props; they cannot prove the app *works* in a browser.

The gap is not theoretical. Setting the price chart's container to `h-0` — so it renders
nothing a user could see — leaves all unit tests green, and fails
`e2e/live/smoke.spec.ts › both lazy-loaded charts paint a non-empty SVG`. Recharts measures
its container to decide what to draw, and jsdom reports every element as 0×0.

So the split is:

- **Vitest** — hook logic, state transitions, error mapping, component contracts.
- **Playwright** — that it renders, paints, lays out, and talks to the backend.

## Two suites: `e2e/mock/` and `e2e/live/`

Playwright itself is split again, by what's behind the API:

- **`e2e/mock/`** — every provider (Yahoo/SEC EDGAR/Finnhub) is swapped for deterministic
  fixtures (`E2E_MOCK_DATA=true`, set by `playwright.config.ts`, see below). No live network
  access, no provider rate limits, so it's the suite that runs in CI on every PR. Because
  the data is fixed, assertions here can pin **exact values** (a specific price, a specific
  sentiment score, an exact set of statement periods) — the whole point of mocking. It
  mirrors nearly all of `e2e/live/`'s interaction coverage too (chart mode/range switching,
  search keyboard navigation, resilience/fault-injection), just against fixed data instead
  of real.
- **`e2e/live/`** — hits the real API and real upstream providers. Not run in CI (no live
  network there); run it locally against a real `DATABASE_URL`. See "Real backend, not
  fixtures" below for the handful of things only real data can prove, which is why it
  exists alongside the mock suite rather than being replaced by it.

## Running them

The consolidated app serves the SPA and `/api/...` from one process, so only one server
is needed — Playwright starts it for you (`npm run dev`) if it isn't already running.

```bash
npm run test:e2e:mock     # e2e/mock/, no live network needed
npm run test:e2e:live     # e2e/live/, needs a real DATABASE_URL and live providers
npm run test:e2e          # both, in that order
npm run test:e2e:ui       # interactive runner (whichever spec you point it at)
npx playwright test e2e/live/statements.spec.ts   # one file
```

`DATABASE_URL` (see `.env`/`.env.local`, §6 Configuration in the repo root README) must be
set either way — both suites exercise the real cache-store layer (`src/server/store.ts`),
just with the provider layer mocked or not.

Neither npm script passes env vars inline. `playwright.config.ts` picks the suite from the
`e2e/mock` or `e2e/live` path passed on the command line and sets `process.env.E2E_MOCK_DATA`
itself accordingly; Playwright's `webServer` inherits this process's env, so the app it
boots sees the same value. CI runs through these exact npm scripts too, and additionally
has no developer `.env.local` of its own, so the `e2e-mock` CI job writes one itself as its
first step (a fixed, non-secret `DATABASE_URL` matching its disposable Postgres service
container).

Extra Playwright flags pass straight through, e.g. a headed or debug run:

```bash
npm run test:e2e:mock -- --headed
npm run test:e2e:live -- --debug
```

`test:e2e:report`/`test:e2e:trace` are thin aliases for `playwright show-report`/
`show-trace`; since each suite writes its own report dir, point them at one explicitly:

```bash
npm run test:e2e:report -- playwright-report/mock
npm run test:e2e:report -- playwright-report/live
```

Every run also writes a [CTRF](https://ctrf.io) json report to `ctrf/<suite>.json`
(`playwright-ctrf-json-reporter`, `playwright.config.ts`). Its only consumer today is CI's
job summary (`ctrf-io/github-test-reporter`, `.github/workflows/ci.yml`) — the Vitest job
gets the same treatment via its built-in `junit` reporter + `junit-to-ctrf`, so both jobs'
summaries share one report style.

First run on a machine needs the browser and its system libraries:

```bash
npx playwright install --with-deps chromium   # --with-deps needs root on Linux
```

On WSL that is usually not enough on its own — WSL images ship without the libraries the
browser links against. See [Installing Playwright on WSL](../docs/playwright-wsl-setup.md),
which covers both the sudo path and a no-root workaround.

## Mock data (`E2E_MOCK_DATA=true`)

Setting `E2E_MOCK_DATA=true` swaps each provider's network-calling seam (the same
`_internal` object each provider's own Vitest suite already spies on — `yahooFinance.ts`'s
`_internal.client`, `secEdgar.ts`/`finnhub.ts`'s `_internal.httpGetJson`/`httpGetText`) for
fixtures in `src/server/mock-data/`. The real mapping/normalization code in each provider
still runs against those fixtures — only the transport is fake — so a broken mapper still
fails the mock suite, not just a broken fixture.

Two symbols are fixtured: `AAPL` (the app's default ticker, so the dashboard "just works"
on load) and `MSFT` (for search/switch-ticker tests). Company names match reality so the
UI reads naturally, but every number is invented — these are not live financials. Any
other symbol (e.g. `ZZZZ`) is absent from every mock provider on purpose, so the
not-found/empty-state UI has something to test against without special-casing.

## Real backend, not fixtures (`e2e/live/`)

`e2e/live/` hits the live API. That is deliberate: the annual/quarterly toggle was once
reported as broken when it was not — a stub was returning identical data for both periods,
so a working toggle looked like a broken one. Only real data distinguishes them, and real
upstream behavior (Yahoo's search ranking, SEC's actual filing text) can only be observed
against the real thing.

The cost is that assertions must not depend on values that move. They assert on
**structure and behaviour** (a row named `Revenue` exists, the columns changed, an SVG has
non-zero geometry), never on a price or a specific figure. `search.spec.ts` reads the top
suggestion out of the DOM rather than assuming a symbol, because Yahoo's ranking shifts —
a search for `MSF` leads with a futures contract, not `MSFT`.

`resilience.spec.ts` (in both suites) injects **failures** via `page.route`, not data: a
backend — mock or live — cannot be asked to return a 503 on cue, and those error paths
would otherwise never be exercised. The interception happens at the browser's network
layer before a request reaches either backend, so the same fault-injection logic works
unchanged in both suites — only the "every other panel still rendered" assertions read
data, and mock's fixed AAPL fixture renders the same headings/tables as live AAPL does.

One live-only test has no mock equivalent: `filings.spec.ts`'s "Score all offers the
filings that are still unscored" needs more unscored filings than
`useFilingSentiments.ts`'s `AUTO_COUNT` (5) auto-scores. The mock fixture deliberately
stays at 2 filings (both auto-scored) so its other tests can pin an exact row count and
badge — enlarging it to exercise this one scenario would come at that cost.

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
  after that. `e2e/live/filings.spec.ts` waits for a cell to leave `…` (with a longer
  timeout) and accepts a badge *or* `n/a`, since whether a *live* filing's text can be
  scored depends on SEC; `e2e/mock/filings.spec.ts` pins the exact badge instead, since its
  filing text is fixed.
