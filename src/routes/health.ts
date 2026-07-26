// Health check for the deployed long-lived Node process (tasks.md T5 / spec.md SCAF-02),
// extended to check DB reachability too (F51) — not just that the process is up.
import { createFileRoute } from '@tanstack/react-router'
import { db } from '@/server/db'
import { pingDb, type StoreDb } from '@/server/store'
import { logger } from '@/server/logger'

export interface HealthReport {
  status: 'ok' | 'degraded'
  db: 'ok' | 'error'
}

/**
 * Report app + DB reachability. Never throws: a DB failure is reflected in the body
 * (`status: "degraded"`, HTTP 503) rather than crashing the health check itself, since a
 * health endpoint that 500s on the exact condition it's meant to surface is useless to a
 * host's uptime monitor.
 */
export async function checkHealth(database: StoreDb = db): Promise<Response> {
  try {
    await pingDb(database)
    return Response.json({ status: 'ok', db: 'ok' } satisfies HealthReport)
  } catch (err) {
    logger.error('Health check: DB unreachable', {
      error: err instanceof Error ? err.message : String(err),
    })
    return Response.json({ status: 'degraded', db: 'error' } satisfies HealthReport, {
      status: 503,
    })
  }
}

export const Route = createFileRoute('/health')({
  server: {
    handlers: {
      GET: async () => checkHealth(),
    },
  },
})
