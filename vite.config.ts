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
    tanstackStart(),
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
    // Phase 0 suites are server-side (config/store/sentiment); jsdom + Testing Library
    // setup is reintroduced when the frontend moves into src/ (see tasks.md T24).
    environment: 'node',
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
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})
