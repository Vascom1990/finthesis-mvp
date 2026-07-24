import { defineConfig, devices } from '@playwright/test'

// e2e/mock/ and e2e/live/ are separate `playwright test` invocations (see package.json's
// test:e2e:mock/test:e2e:live) — split their report/output dirs so one suite's run can't
// overwrite or get mixed up with the other's (npm's pretest:e2e:* hooks also clear each
// dir before its run — see scripts/clean-e2e-report.mjs). Determined from the test-dir CLI
// arg rather than an env var, since npm scripts intentionally pass no inline env vars.
const SUITE = process.argv.some((arg) => arg.includes('e2e/mock')) ? 'mock' : 'live'

// This process's env is inherited by the `webServer` child below (`npm run dev`), so
// setting it here — rather than in an npm script or a dedicated env file — is what tells
// the app which mode to boot in for this suite. See e2e/README.md.
process.env.E2E_MOCK_DATA = SUITE === 'mock' ? 'true' : 'false'

// E2E runs against the *real*, consolidated app (frontend + /api/... same-origin) — see
// e2e/README.md. Assertions target structure and behaviour (a row exists, columns
// changed, an SVG painted) rather than specific market values, which move with the
// market.
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

export default defineConfig({
  testDir: './e2e',
  // Provider calls (SEC, Yahoo) are slower than a typical local app, and the first
  // request for a symbol may be a cold fetch rather than a cache hit.
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  outputDir: `test-results/${SUITE}`,
  reporter: [
    process.env.CI ? ['github'] : ['list'],
    ['html', { open: 'never', outputFolder: `playwright-report/${SUITE}` }],
    // CTRF json, always written (not just in CI) so it's available to inspect locally too.
    // .github/workflows/ci.yml's e2e-mock job turns it into a job summary
    // (ctrf-io/github-test-reporter) — same tool as the Vitest job's summary, so both CI
    // checks get a consistent report style.
    ['playwright-ctrf-json-reporter', { outputDir: 'ctrf', outputFile: `${SUITE}.json` }],
  ],

  use: {
    baseURL: BASE_URL,
    trace: 'on',
    screenshot: 'on',
    video: 'on',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  // Reuse an already-running dev server locally; boot one in CI. One process serves both
  // the SPA and /api/... — no separate backend to start.
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
