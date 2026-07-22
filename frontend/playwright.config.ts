import { defineConfig, devices } from '@playwright/test';

// E2E runs against the *real* backend, so assertions target structure and behaviour
// (a row exists, columns changed, an SVG painted) rather than specific market values,
// which move with the market. Start the API first: see e2e/README.md.
const API_URL = process.env.VITE_API_URL ?? 'http://127.0.0.1:8000';
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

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
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],

  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  // Reuse an already-running dev server locally; boot one in CI.
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { VITE_API_URL: API_URL },
  },
});
