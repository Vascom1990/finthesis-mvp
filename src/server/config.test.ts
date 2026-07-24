// Ported from the acceptance criteria in spec.md P1-CORE-4 (env module surface + defaults +
// fail-fast) — backend/config.py has no dedicated pytest suite of its own (it's exercised
// indirectly via conftest.py's dummy DATABASE_URL), so these tests are derived straight from
// the spec rather than a 1:1 port of an existing Python test file.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadSettings } from './config'

const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'CORS_ORIGINS',
  'FINNHUB_API_KEY',
  'TWELVEDATA_API_KEY',
  'MARKETAUX_API_KEY',
  'COINGECKO_API_KEY',
  'SEC_EDGAR_USER_AGENT',
  'INGEST_ENABLED',
  'INGEST_INTERVAL_MINUTES',
  'TRACKED_TICKERS',
  'MOCK_PROVIDERS',
] as const

let savedEnv: Record<string, string | undefined>

beforeEach(() => {
  savedEnv = Object.fromEntries(REQUIRED_ENV_VARS.map((name) => [name, process.env[name]]))
  for (const name of REQUIRED_ENV_VARS) delete process.env[name]
  process.env.DATABASE_URL = 'postgresql://user:pass@host/db'
})

afterEach(() => {
  for (const name of REQUIRED_ENV_VARS) {
    if (savedEnv[name] === undefined) delete process.env[name]
    else process.env[name] = savedEnv[name]
  }
})

describe('config.loadSettings — defaults (spec.md P1-CORE-4)', () => {
  it('exposes the same settings surface with matching defaults', () => {
    const settings = loadSettings()

    expect(settings.databaseUrl).toBe('postgresql://user:pass@host/db')
    expect(settings.corsOrigins).toEqual(['http://localhost:5173'])
    expect(settings.finnhubApiKey).toBeNull()
    expect(settings.twelvedataApiKey).toBeNull()
    expect(settings.marketauxApiKey).toBeNull()
    expect(settings.coingeckoApiKey).toBeNull()
    expect(settings.secEdgarUserAgent).toBeNull()
    expect(settings.ingestEnabled).toBe(false)
    expect(settings.ingestIntervalMinutes).toBe(60)
    expect(settings.trackedTickers).toEqual(['AAPL'])
    expect(settings.mockProviders).toBe(false)
  })

  it('reads provider keys and CORS/tracked-ticker CSV lists when set', () => {
    process.env.FINNHUB_API_KEY = 'fh-key'
    process.env.SEC_EDGAR_USER_AGENT = 'finthesis test@example.com'
    process.env.CORS_ORIGINS = 'http://a.test, http://b.test ,,'
    process.env.TRACKED_TICKERS = ' aapl , msft,'

    const settings = loadSettings()

    expect(settings.finnhubApiKey).toBe('fh-key')
    expect(settings.secEdgarUserAgent).toBe('finthesis test@example.com')
    // Whitespace trimmed, blank entries dropped — matches config.py's `_split_csv`.
    expect(settings.corsOrigins).toEqual(['http://a.test', 'http://b.test'])
    expect(settings.trackedTickers).toEqual(['aapl', 'msft'])
  })
})

describe('config.loadSettings — fail-fast (spec.md P1-CORE-4 / P1-SCAF-4)', () => {
  it('throws when DATABASE_URL is missing', () => {
    delete process.env.DATABASE_URL
    expect(() => loadSettings()).toThrow(/DATABASE_URL/)
  })

  it('throws when INGEST_INTERVAL_MINUTES is non-numeric', () => {
    process.env.INGEST_INTERVAL_MINUTES = 'not-a-number'
    expect(() => loadSettings()).toThrow(/INGEST_INTERVAL_MINUTES must be an integer/)
  })

  it('throws when INGEST_INTERVAL_MINUTES is below the minimum of 1', () => {
    process.env.INGEST_INTERVAL_MINUTES = '0'
    expect(() => loadSettings()).toThrow(/INGEST_INTERVAL_MINUTES must be >= 1/)
  })

  it('accepts a valid INGEST_INTERVAL_MINUTES override', () => {
    process.env.INGEST_INTERVAL_MINUTES = '15'
    expect(loadSettings().ingestIntervalMinutes).toBe(15)
  })
})

describe('config.loadSettings — INGEST_ENABLED boolean parsing', () => {
  it.each(['1', 'true', 'TRUE', 'yes', 'on'])('treats %j as enabled', (raw) => {
    process.env.INGEST_ENABLED = raw
    expect(loadSettings().ingestEnabled).toBe(true)
  })

  it.each(['0', 'false', 'no', 'off', ''])('treats %j as disabled', (raw) => {
    process.env.INGEST_ENABLED = raw
    expect(loadSettings().ingestEnabled).toBe(false)
  })
})

describe('config.loadSettings — MOCK_PROVIDERS (mock e2e suite, e2e/README.md)', () => {
  it('flips mockProviders on and fabricates a finnhubApiKey when unset', () => {
    process.env.MOCK_PROVIDERS = 'true'
    const settings = loadSettings()

    expect(settings.mockProviders).toBe(true)
    expect(settings.finnhubApiKey).not.toBeNull()
  })

  it('a real FINNHUB_API_KEY still wins over the mock fallback', () => {
    process.env.MOCK_PROVIDERS = 'true'
    process.env.FINNHUB_API_KEY = 'fh-key'

    expect(loadSettings().finnhubApiKey).toBe('fh-key')
  })
})
