// Registers jest-dom matchers (toBeInTheDocument, etc.) on Vitest's expect.
import '@testing-library/jest-dom/vitest'

import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Unmount rendered components between tests. Vitest globals are off, so Testing
// Library's automatic cleanup doesn't self-register — do it explicitly.
afterEach(cleanup)

// jsdom has no matchMedia implementation; useTheme (rendered app-wide via ThemeToggle)
// reads it on mount, so every suite that renders the app needs this stub, not just
// useTheme's own tests. Defaults to "no preference" — tests that need a specific
// prefers-color-scheme value override it themselves.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })
}
