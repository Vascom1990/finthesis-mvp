// Central application configuration — ports backend/config.py.
//
// Every setting comes from environment variables (`process.env`, e.g. from a `.env` file in
// development — loaded by the runtime/dev tooling, not by this module). No secrets live in
// code. Import the ready-made `settings` instance:
//
//     import { settings } from '@/server/config'
//     settings.databaseUrl
import { z } from 'zod'

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function envBool(name: string, defaultValue = false): boolean {
  const raw = process.env[name]
  if (raw === undefined) return defaultValue
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase())
}

/**
 * Parse an int env var with a clear startup error rather than a raw NaN/parse failure.
 * Unset/blank -> default; non-numeric or below `minimum` -> throws.
 */
function envInt(name: string, defaultValue: number, minimum = 1): number {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return defaultValue
  const value = z.coerce.number().int().safeParse(raw)
  if (!value.success) {
    throw new Error(`${name} must be an integer (got ${JSON.stringify(raw)}).`)
  }
  if (value.data < minimum) {
    throw new Error(`${name} must be >= ${minimum} (got ${value.data}).`)
  }
  return value.data
}

export interface Settings {
  // Core.
  databaseUrl: string
  corsOrigins: readonly string[]

  // Provider credentials. All optional — a missing value simply means that provider is not
  // configured. yahoo-finance2 (Yahoo) needs no credentials.
  finnhubApiKey: string | null
  twelvedataApiKey: string | null
  marketauxApiKey: string | null
  coingeckoApiKey: string | null
  // SEC requires a descriptive User-Agent, e.g. "finthesis you@example.com".
  secEdgarUserAgent: string | null

  // Scheduled ingestion. Off by default so local dev / tests don't hit providers on a
  // timer; enable in the deployment that should run the batch jobs.
  ingestEnabled: boolean
  ingestIntervalMinutes: number
  trackedTickers: readonly string[]

  // When true, every provider serves deterministic fixtures (src/server/mock-data/)
  // instead of calling Yahoo/SEC/Finnhub — see e2e/README.md. Lets the Playwright suite
  // in e2e/ run in CI without live network access or provider rate limits.
  mockProviders: boolean
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, {
    message:
      'DATABASE_URL is not set. Copy .env to .env.local and set it (see CLAUDE.md).',
  }),
})

// Exported (not just the `settings` singleton below) so tests can exercise it directly
// against a manipulated `process.env` without relying on ESM module-cache reset tricks.
export function loadSettings(): Settings {
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env to .env.local and set it (see CLAUDE.md).',
    )
  }

  const mockProviders = envBool('MOCK_PROVIDERS', false)

  return {
    databaseUrl: parsed.data.DATABASE_URL,
    corsOrigins: splitCsv(process.env.CORS_ORIGINS ?? 'http://localhost:5173'),
    // In mock mode, fetchCompanyNews only needs a truthy key to proceed to the (mocked)
    // network call — no real Finnhub account is involved.
    finnhubApiKey: process.env.FINNHUB_API_KEY || (mockProviders ? 'mock-providers-key' : null),
    twelvedataApiKey: process.env.TWELVEDATA_API_KEY || null,
    marketauxApiKey: process.env.MARKETAUX_API_KEY || null,
    coingeckoApiKey: process.env.COINGECKO_API_KEY || null,
    secEdgarUserAgent: process.env.SEC_EDGAR_USER_AGENT || null,
    ingestEnabled: envBool('INGEST_ENABLED', false),
    ingestIntervalMinutes: envInt('INGEST_INTERVAL_MINUTES', 60, 1),
    trackedTickers: splitCsv(process.env.TRACKED_TICKERS ?? 'AAPL'),
    mockProviders,
  }
}

export const settings = loadSettings()
