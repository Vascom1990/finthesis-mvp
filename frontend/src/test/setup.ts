// Registers jest-dom matchers (toBeInTheDocument, etc.) on Vitest's expect.
import '@testing-library/jest-dom/vitest'

import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Unmount rendered components between tests. Vitest globals are off, so Testing
// Library's automatic cleanup doesn't self-register — do it explicitly.
afterEach(cleanup)
