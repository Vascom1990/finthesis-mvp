// Config for `npm run test:live` — the real-upstream-provider integration suite
// (src/server/providers/*.live.test.ts). Deliberately NOT built via `mergeConfig` on top
// of vite.config.ts: mergeConfig concatenates array fields (include/exclude) rather than
// overriding them, which would silently re-merge in the base config's `exclude:
// ['**/*.live.test.ts']` and exclude these very files. Self-contained instead — these
// tests are plain Node calls into src/server/providers/*.ts, so they don't need the
// TanStack Start/Nitro/React plugins or jsdom environment the base config sets up for the
// rest of the app.
//
// Needs real network access and real provider credentials (SEC_EDGAR_USER_AGENT,
// FINNHUB_API_KEY from .env.local, loaded by the npm script via Node's --env-file flags,
// not by this config). Never run in CI — see e2e/README.md and CLAUDE.md's Commands section.
import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // Keep in sync with the `paths` entry in tsconfig.json / vite.config.ts.
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/server/providers/*.live.test.ts'],
    env: {
      // config.ts fail-fasts on a missing DATABASE_URL at import time; these tests never
      // touch the DB, so a dummy value is enough (mirrors vite.config.ts's own stub).
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    },
    // Real network round-trips (SEC EDGAR companyfacts is a large payload; Yahoo can be
    // slow on a cold quote) need more headroom than the default suite's mocked calls.
    testTimeout: 30_000,
  },
})
