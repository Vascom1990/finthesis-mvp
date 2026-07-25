import { defineConfig, devices } from '@playwright/test'

// This process's env is inherited by the `webServer` child below (`npm run dev`), so
// setting it here — rather than in an npm script or a dedicated env file — is what tells
// the app to boot with providers swapped for deterministic fixtures. See e2e/README.md.
// The one Playwright suite here always runs against mock data — the real-upstream-provider
// concern lives in `npm run test:live` (Vitest) instead, since it doesn't need a browser.
process.env.MOCK_PROVIDERS = 'true'

// E2E runs against the *real*, consolidated app (frontend + /api/... same-origin) — see
// e2e/README.md. Assertions target structure and behaviour (a row exists, columns
// changed, an SVG painted) rather than specific values, which live in Vitest component
// tests instead.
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
  outputDir: 'test-results',
  reporter: [
    process.env.CI ? ['github'] : ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    // CTRF json, always written (not just in CI) so it's available to inspect locally too.
    // .github/workflows/ci.yml's e2e job turns it into a job summary
    // (ctrf-io/github-test-reporter) — same tool as the Vitest job's summary, so both CI
    // checks get a consistent report style.
    ['playwright-ctrf-json-reporter', { outputDir: 'ctrf', outputFile: 'e2e.json' }],
  ],

  use: {
    baseURL: BASE_URL,
    // Capturing these unconditionally for every test (not just failures), across 3
    // browsers x 28 tests, filled the CI container's disk mid-run (ENOSPC), corrupting
    // a trace zip and manifesting as test flakiness unrelated to the tests themselves.
    // In CI, retain-on-failure keeps the debugging value where it's actually needed;
    // locally, disk space isn't a concern, so capture everything for full reports.
    trace: process.env.CI ? 'retain-on-failure' : 'on',
    screenshot: process.env.CI ? 'only-on-failure' : 'on',
    video: process.env.CI ? 'retain-on-failure' : 'on',
  },

  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],

  // Reuse an already-running dev server locally; boot one in CI. One process serves both
  // the SPA and /api/... — no separate backend to start.
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
