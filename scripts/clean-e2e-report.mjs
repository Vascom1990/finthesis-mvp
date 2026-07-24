// Removes one e2e suite's stale Playwright report/output before a fresh run, so a
// previous failure's trace/screenshot/HTML report can't be misread as belonging to the
// current run (see playwright.config.ts — each suite gets its own report/output dir).
import { rmSync } from 'node:fs'

const suite = process.argv[2]
if (suite !== 'mock' && suite !== 'live') {
  throw new Error(`Usage: node scripts/clean-e2e-report.mjs <mock|live> (got ${JSON.stringify(suite)})`)
}

for (const dir of [`playwright-report/${suite}`, `test-results/${suite}`]) {
  rmSync(dir, { recursive: true, force: true })
}
