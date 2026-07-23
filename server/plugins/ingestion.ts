// Nitro startup plugin skeleton (tasks.md T5). Runs once on server boot.
//
// node-cron scheduling of the ingestion batch job is wired in here at T20 (Phase 2b),
// gated by `settings.ingestEnabled`, single-instance. Intentionally a no-op until then.
import { definePlugin } from 'nitro'

export default definePlugin(() => {
  // No-op — see T20.
})
