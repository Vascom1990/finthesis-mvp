import { defineConfig, devices } from '@playwright/test'

// E2E runs against the *real*, consolidated app (frontend + /api/... same-origin) — see
// e2e/README.md. Assertions target structure and behaviour (a row exists, columns
// changed, an SVG painted) rather than specific market values, which move with the
// market.
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

// e2e/mock/ (E2E_MOCK_DATA=true) and e2e/live/ are separate `playwright test` invocations
// (see package.json's test:e2e:mock/test:e2e:live) — split their report/output dirs so one
// suite's run can't overwrite or get mixed up with the other's (npm's pretest:e2e:* hooks
// also clear each dir before its run — see scripts/clean-e2e-report.mjs).
const SUITE = process.env.E2E_MOCK_DATA === 'true' ? 'mock' : 'live'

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
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: `playwright-report/${SUITE}` }]]
    : [['list'], ['html', { open: 'never', outputFolder: `playwright-report/${SUITE}` }]],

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
