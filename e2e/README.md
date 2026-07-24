# End-to-end tests

Playwright tests that drive the app in a real Chromium browser.

## Why these exist alongside the Vitest suite

The Vitest tests run in jsdom, which has no layout engine and never paints. They prove
components mount with the right props; they cannot prove the app *works* in a browser.

The gap is not theoretical. Setting the price chart's container to `h-0` — so it renders
nothing a user could see — leaves all unit tests green, and fails
`dashboard.tests.ts › charts › both lazy-loaded charts paint a non-empty SVG` (shared by
both suites — see "Shared spec files" below). Recharts measures its container to decide
what to draw, and jsdom reports every element as 0×0.

So the split is:

- **Vitest** — hook logic, state transitions, error mapping, component contracts.
- **Playwright** — that it renders, paints, lays out, and talks to the backend.

## Two suites: `e2e/mock/` and `e2e/live/`

Playwright itself is split again, by what's behind the API:

- **`e2e/mock/`** — every provider (Yahoo/SEC EDGAR/Finnhub) is swapped for deterministic
  fixtures (`E2E_MOCK_DATA=true`, set by `playwright.config.ts`, see below). No live network
  access, no provider rate limits, so it's the suite that runs in CI on every PR.
- **`e2e/live/`** — hits the real API and real upstream providers. Not run in CI (no live
  network there); run it locally against a real `DATABASE_URL`.

Both suites assert only **structure and behaviour** — a row exists, columns changed shape,
an SVG painted with real geometry — never a specific price, sentiment score, or exact set
of statement periods. Exact-value regression coverage for provider data lives in Vitest
component tests instead (`src/features/<feature>/*.test.tsx`), using
[`zocker`](https://zocker.sigrist.dev/) to generate schema-valid objects from
`src/server/schemas.ts` and `.supply()` to pin only the field(s) each test cares about —
see "Shared spec files" below for why, and "Real backend, not fixtures" for the handful of
things only real data can prove that live still exists to cover.

## Shared spec files (`e2e/specs/`)

Once neither suite pins exact values, their test bodies are identical except for which
data source answers the API — so each feature's tests are written once, in
`e2e/specs/<feature>.tests.ts`, exporting a function (e.g. `dashboardTests()`) that calls
`test.describe`/`test` when invoked. `e2e/mock/<feature>.spec.ts` and
`e2e/live/<feature>.spec.ts` are two-line shims that import and call that function — real
spec files Playwright collects normally, so `playwright.config.ts`'s `testDir`, `SUITE`
detection, and `webServer` wiring (below) are untouched.

The shared files are named `*.tests.ts`, not `*.spec.ts`, on purpose: Playwright's default
`testMatch` never collects them directly, so there's no risk of a bare `npx playwright
test` or `test:e2e:ui` (no `e2e/mock`/`e2e/live` path arg) picking them up a third time
with an undetermined `E2E_MOCK_DATA`.

Where a test can't be generalized across both data sources (only one case today — filings'
"Score all"), the shared function takes an explicit parameter from each shim (e.g.
`filingsTests({ mock: true })`) rather than reading `process.env.E2E_MOCK_DATA` inside the
test body — that variable is set by `playwright.config.ts`'s top-level code, which reruns
in every worker process, and a worker's own `process.argv` doesn't reliably contain the
`e2e/mock` substring the way the orchestrator process's argv (which starts `webServer`)
does.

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

One test in the shared `filings.tests.ts` has no mock equivalent: "Score all offers the
filings that are still unscored" needs more unscored filings than
`useFilingSentiments.ts`'s `AUTO_COUNT` (5) auto-scores. The mock fixture deliberately
stays at 2 filings (both auto-scored), so `e2e/mock/filings.spec.ts` passes `mock: true`
and the test skips itself via `test.skip(mock, ...)` when run there.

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
  after that. The shared `filings.tests.ts` waits for a cell to leave `…` (with a longer
  timeout) and accepts a badge *or* `n/a`/`—`, since whether a filing's text can be scored
  depends on SEC (or, in mock mode, resolves deterministically but is asserted the same
  general way — see "Two suites" above for why exact values moved to Vitest).
