import path from 'node:path'
// `defineConfig` comes from vitest/config (not vite) so the `test` block below is typed.
import { defineConfig } from 'vitest/config'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://tanstack.com/start — Vite + Nitro (Node preset, the default production output).
export default defineConfig({
  plugins: [
    tailwindcss(),
    tanstackStart({
      // Route/API modules are co-located with their tests (route.ts + route.test.ts) rather
      // than split into a __tests__ dir, so the file-based route generator needs to skip
      // *.test.ts(x) explicitly — otherwise it warns on every one as an unrecognised route.
      router: { routeFileIgnorePattern: '\\.test\\.tsx?$' },
    }),
    // `serverDir` defaults to `false` (TanStack Start owns request routing under
    // src/routes/); enable it only for `server/plugins/` — the Nitro-level startup
    // plugin (node-cron ingestion, tasks.md T20) lives outside src/, per design.md §1.
    nitro({ serverDir: './server' }),
    viteReact(),
  ],
  resolve: {
    // Keep in sync with the `paths` entry in tsconfig.json.
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    // jsdom + Testing Library so the moved frontend component/hook suites (tasks.md
    // T21/T24) run alongside the server-side suites (config/store/sentiment/routes),
    // which don't touch the DOM and are unaffected by the environment choice.
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: false,
    env: {
      // A dummy DATABASE_URL so importing src/server/config.ts's `settings` singleton
      // (which fail-fasts on a missing DATABASE_URL, like config.py) doesn't blow up every
      // test file that imports it — mirrors backend/conftest.py's `os.environ.setdefault`.
      // No real database is touched: suites that need one use src/test/db.ts (pglite).
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    },
    // Vitest's default glob would also match the Playwright specs in e2e/, which need a
    // real browser. Keep the unit suite to src; `npm run test:e2e` runs the rest.
    // (Nitro's serverDir scans server/ recursively for plugin files, so tests for
    // server/plugins/*.ts live under src/server/ instead and import the plugin by
    // relative path — keeping server/ import-free of anything but real plugins.)
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // *.live.test.ts hits real upstream providers with real credentials — excluded from
    // the default suite (mocked-DB, no network) and run separately via
    // `npm run test:live` / vitest.live.config.ts instead.
    exclude: ['**/*.live.test.ts'],
    // Always written (not just in CI) so it's available to inspect locally too.
    // .github/workflows/ci.yml converts the JUnit file to CTRF (junit-to-ctrf) for an
    // at-a-glance job-summary table — no CTRF reporter ships for Vitest mature enough to
    // use directly. The `html` reporter (requires @vitest/ui) is the full native report —
    // open test-results/html/index.html directly after a local `pnpm test`, or in CI it's
    // uploaded as an artifact and linked from the job summary via viewer.vitest.dev
    // (see ci.yml) so it's readable from a PR with no download/unzip step. On installed
    // Vitest 4.x the html reporter's output path is set via the top-level `outputFile.html`
    // key, not a reporter-tuple `outputDir` option (that's Vitest 5+ only — verified against
    // the installed @vitest/ui source, since the current vitest.dev docs describe 5.x).
    reporters: ['default', 'junit', 'html'],
    outputFile: {
      junit: './test-results/junit.xml',
      html: './test-results/html/index.html',
    },
  },
})
