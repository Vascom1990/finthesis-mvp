# End-to-end tests

Playwright tests that drive the app in a real browser — Chromium, Firefox, and WebKit
(`playwright.config.ts`'s `projects`); every spec runs once per engine.

## Why these exist alongside the Vitest suite

The Vitest tests run in jsdom, which has no layout engine and never paints. They prove
components mount with the right props; they cannot prove the app *works* in a browser.

The gap is not theoretical. Setting the price chart's container to `h-0` — so it renders
nothing a user could see — leaves all unit tests green, and fails
`dashboard.spec.ts › charts › both lazy-loaded charts paint a non-empty SVG`. Recharts
measures its container to decide what to draw, and jsdom reports every element as 0×0.

So the split is:

- **Vitest** — hook logic, state transitions, error mapping, component contracts, and (via
  `pnpm run test:live`, see below) real-provider response shapes.
- **Playwright** — that it renders, paints, lays out, and talks to the backend.

## One suite, mock data always

Every provider (Yahoo/SEC EDGAR/Finnhub) is swapped for deterministic fixtures
(`MOCK_PROVIDERS=true`, set unconditionally by `playwright.config.ts`). No live network
access, no provider rate limits — this is the suite that runs in CI on every PR.

Assertions target only **structure and behaviour** — a row exists, columns changed shape,
an SVG painted with real geometry — never a specific price, sentiment score, or exact set
of statement periods. Exact-value regression coverage for provider data lives in Vitest
component tests instead (`src/features/<feature>/*.test.tsx`), using
[`zocker`](https://zocker.sigrist.dev/) to generate schema-valid objects from
`src/server/schemas.ts` and pin only the field(s) each test cares about.

Real upstream data still gets verified — just not here. See "Real-provider integration
(`pnpm run test:live`)" below for where that moved and why.

## Running them

The consolidated app serves the SPA and `/api/...` from one process, so only one server
is needed — Playwright starts it for you (`pnpm dev`) if it isn't already running.

```bash
pnpm run test:e2e          # the whole suite
pnpm run test:e2e:ui       # interactive runner
pnpm exec playwright test e2e/statements.spec.ts   # one file
```

`DATABASE_URL` (see `.env`/`.env.local`, §6 Configuration in the repo root README) must be
set — the suite still exercises the real cache-store layer (`src/server/store.ts`), just
with the provider layer mocked.

Extra Playwright flags pass straight through, e.g. a headed or debug run:

```bash
pnpm run test:e2e -- --headed
pnpm run test:e2e -- --debug
```

`test:e2e:report`/`test:e2e:trace` are thin aliases for `playwright show-report`/
`show-trace`.

Every run also writes a [CTRF](https://ctrf.io) json report to `ctrf/e2e.json`
(`playwright-ctrf-json-reporter`, `playwright.config.ts`). Its only consumer today is CI's
job summary (`ctrf-io/github-test-reporter`, `.github/workflows/ci.yml`) — the Vitest job
gets the same treatment via its built-in `junit` reporter + `junit-to-ctrf`, so both jobs'
summaries share one report style.

First run on a machine needs all three browsers and their system libraries:

```bash
pnpm exec playwright install --with-deps   # --with-deps needs root on Linux
```

(Add a browser name, e.g. `... --with-deps webkit`, to install just one.)

On WSL that is usually not enough on its own — WSL images ship without the libraries the
browsers link against, and WebKit in particular pulls in a much longer dependency list than
Chromium (gstreamer, libflite, libmanette, ...). Missing libraries show up as
`error while loading shared libraries: lib*.so` when a test runs; resolve each one via
`apt-file search lib*.so` or <https://packages.ubuntu.com>, then `sudo apt-get install`
the owning package (or `apt-get download` + unpack to `~/.local` and set
`LD_LIBRARY_PATH` if you don't have root).

CI runs inside Playwright's own Docker image instead (`.github/workflows/e2e.yml`'s `e2e`
job), which ships all three engines with every OS dependency pre-installed — nothing to
install there.

### Mobile emulation: verified feasible, not enabled

Playwright's device presets (`devices['iPhone 15']`, `devices['Pixel 7']`, etc.) aren't a
separate browser — they layer a mobile viewport, user agent, and `hasTouch`/`isMobile` onto
the same Chromium/WebKit binaries already installed (iOS presets route through WebKit,
Android presets through Chromium; Firefox has no mobile presets at all). Confirmed working
locally against this app with `test.use({ ...devices['iPhone 15'] })` before deciding not to
add it as a project — each additional project reruns the whole suite, and mobile coverage
wasn't asked for yet. `dashboard.spec.ts`'s *"renders on a mobile viewport without
horizontal page overflow"* is the only mobile-shaped check today, and it's a plain
`setViewportSize`, not real device emulation (no touch input, no mobile UA). Revisit as a
`projects` addition if mobile-specific behaviour (touch interactions, `isMobile`-gated code)
ever needs its own coverage.

## Mock data (`MOCK_PROVIDERS=true`)

Setting `MOCK_PROVIDERS=true` swaps each provider's network-calling seam (the same
`_internal` object each provider's own Vitest suite already spies on — `yahooFinance.ts`'s
`_internal.client`, `secEdgar.ts`/`finnhub.ts`'s `_internal.httpGetJson`/`httpGetText`) for
fixtures in `src/server/mock-data/`. The real mapping/normalization code in each provider
still runs against those fixtures — only the transport is fake — so a broken mapper still
fails the suite, not just a broken fixture.

Two symbols are fixtured: `AAPL` (the app's default ticker, so the dashboard "just works"
on load) and `MSFT` (for search/switch-ticker tests). Company names match reality so the
UI reads naturally, but every number is invented — these are not live financials. Any
other symbol (e.g. `ZZZZ`) is absent from every mock provider on purpose, so the
not-found/empty-state UI has something to test against without special-casing.

The news fixtures are **range-aware**: `mock-data/finnhub.ts` reads the `from`/`to` dates
off the request and returns articles inside that window, so the #79 browsing controls
(date range + count) exercise a real round trip rather than being answered with the same
recent handful whatever is asked for. It returns 12 articles, which is two pages at the
default page size of 10 — enough for `news.spec.ts` to observe paging.

## Real-provider integration (`pnpm run test:live`)

Real upstream data (Yahoo/SEC EDGAR/Finnhub) is still exercised — just not through a
browser. What real data uniquely proves is that the *server-side* pipeline (a real `fetch`/
`yahoo-finance2` call → cheerio HTML parsing → `zod` schema validation) still holds up —
that's a server concern, not a rendering one, so it lives as a Vitest suite instead:
`src/server/providers/{yahooFinance,secEdgar,finnhub}.live.test.ts`, run via
`pnpm run test:live` (see `vitest.live.config.ts` and `package.json`). It calls each
provider's exported functions directly against the real network and asserts the result
matches the same schema the corresponding `/api/...` route validates against.

**Not run in CI, ever** — it needs live upstream access and real provider credentials
(`SEC_EDGAR_USER_AGENT`, `FINNHUB_API_KEY` in `.env.local`) that CI doesn't have. It's a
local/manual check a developer runs against their own `.env.local`; the Finnhub file skips
itself cleanly if no API key is configured.

The annual/quarterly toggle bug that originally motivated a real-data check — a stub
returning identical data for both periods, so a working toggle looked broken — is exactly
the kind of thing `secEdgar.live.test.ts` (real SEC EDGAR `companyfacts`) catches: it
compares real annual vs. quarterly periods, not fixture-shaped ones.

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
  accepts a badge *or* `n/a`/`—`, since the mock fixture resolves deterministically but is
  asserted the same general way (see "One suite, mock data always" above for why exact
  values live in Vitest instead).
- **Full local runs (`workers: undefined`, i.e. one per CPU core) can flake under load** —
  seen once locally: `search.spec.ts › an empty ticker is rejected in the client without a
  request` failed with a stray request captured, then passed 3/3 isolated and clean on the
  next full run. Resource contention across many parallel workers against one dev server +
  DB, not a real bug or a browser-specific issue. CI pins `workers: 1` specifically to avoid
  this class of flake (see `.github/workflows/ci.yml` and
  [Playwright's own CI guidance](https://playwright.dev/docs/ci)); a local flake here isn't
  a CI signal.
