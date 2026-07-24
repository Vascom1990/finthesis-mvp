// Removes the e2e suite's stale Playwright report/output before a fresh run, so a
// previous failure's trace/screenshot/HTML report can't be misread as belonging to the
// current run (see playwright.config.ts).
import { rmSync } from 'node:fs'

for (const dir of ['playwright-report', 'test-results']) {
  rmSync(dir, { recursive: true, force: true })
}
