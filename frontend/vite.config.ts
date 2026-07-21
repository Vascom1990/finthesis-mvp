import path from 'node:path'
// `defineConfig` comes from vitest/config (not vite) so the `test` block below is typed.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Keep in sync with the `paths` entries in tsconfig.json / tsconfig.app.json.
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: false,
    // Vitest's default glob would also match the Playwright specs in e2e/, which need a
    // real browser. Keep the unit suite to src; `npm run test:e2e` runs the rest.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})
