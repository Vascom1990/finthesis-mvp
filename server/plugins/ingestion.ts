// Nitro startup plugin (tasks.md T5 skeleton, wired at T20). Runs once on server boot.
//
// Starts the yfinance-prices ingestion job on a node-cron schedule, gated by
// `settings.ingestEnabled` (off by default, so dev/tests never hit providers on a
// timer), single-instance. The job itself lives in src/server/ingestion.ts.
import { definePlugin } from 'nitro'
import { scheduleIngestion } from '../../src/server/ingestion'

export default definePlugin((nitroApp) => {
  const task = scheduleIngestion()
  if (!task) return

  // Stop the scheduler cleanly when the Nitro server shuts down.
  nitroApp.hooks.hook('close', () => {
    void task.stop()
  })
})
