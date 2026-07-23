// SEC EDGAR provider client — ports backend/providers/sec_edgar.py.
//
// SEC EDGAR is the authoritative, public-domain source for **US-listed** financial
// statements, exposed as XBRL `companyfacts`. This module normalizes those facts into
// simple statement tables (income / balance / cash-flow, annual + quarterly) so no
// vendor JSON shape leaks past this layer.
//
// Two SEC conventions we respect:
// - SEC asks every client to send a descriptive `User-Agent` (from
//   `settings.secEdgarUserAgent`) and to stay under ~10 req/s. We cache the
//   ticker→CIK map in memory (module scope) so it's fetched once per process.
// - EDGAR is US-only. A symbol absent from the ticker→CIK map isn't an error — it's an
//   *unsupported* (typically non-US) symbol; `lookupCik` returns null and the caller
//   turns that into a friendly message.
//
// Like the other providers, network calls are **best-effort**: a transport/parse
// failure logs and returns a safe absent sentinel (`null`) rather than throwing, so one
// flaky SEC call degrades this feature instead of 500-ing the app.
import { settings } from '../config'

// SEC endpoints. The ticker→CIK map lives on www.sec.gov; XBRL facts + submissions on
// data.sec.gov; filing documents are served from the www.sec.gov Archives.
export const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'

// SEC blocks requests without a descriptive User-Agent. Prefer the configured one; fall
// back to a generic identifier so the feature still works in dev without config.
const DEFAULT_USER_AGENT = 'finthesis-mvp (set SEC_EDGAR_USER_AGENT to your contact)'

const HTTP_TIMEOUT_MS = 15_000 // companyfacts payloads are large but not slow.

function headers(accept = 'application/json'): Record<string, string> {
  return {
    'User-Agent': settings.secEdgarUserAgent || DEFAULT_USER_AGENT,
    Accept: accept,
  }
}

async function httpGetJson(url: string): Promise<unknown | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS)
    try {
      const response = await fetch(url, { headers: headers(), signal: controller.signal })
      if (!response.ok) return null
      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return null
  }
}

// The single network choke point this module calls through, held on a mutable object so
// tests can replace it (mirrors the Python suite's `monkeypatch.setattr(sec_edgar,
// "_http_get_json", ...)` convention — an ESM `export function` binding can't be
// reassigned by a spy from outside the module the way Python's attribute patching can).
export const _internal = { httpGetJson }

// Internal: signals the CIK map couldn't be loaded so the module-scope cache never
// memoizes an empty map — a later call retries the fetch.
class TransientEmptyMapError extends Error {}

let cikMapPromise: Promise<Map<string, string>> | null = null

async function loadTickerCikMap(): Promise<Map<string, string>> {
  const raw = (await _internal.httpGetJson(TICKERS_URL)) as Record<
    string,
    { ticker?: unknown; cik_str?: unknown }
  > | null
  if (!raw) throw new TransientEmptyMapError()
  const mapping = new Map<string, string>()
  for (const entry of Object.values(raw)) {
    const ticker = String(entry?.ticker ?? '').toUpperCase()
    const cik = entry?.cik_str
    if (ticker && cik !== undefined && cik !== null) {
      mapping.set(ticker, String(Number(cik)).padStart(10, '0'))
    }
  }
  return mapping
}

/** Return {TICKER: zero-padded 10-digit CIK}, cached in-process after first success. */
async function tickerCikMap(): Promise<Map<string, string>> {
  if (!cikMapPromise) {
    cikMapPromise = loadTickerCikMap().catch((err) => {
      // A failed load must not be memoized: clear the cache so a retry hits the network.
      cikMapPromise = null
      throw err
    })
  }
  return cikMapPromise
}

/**
 * Return the 10-digit zero-padded CIK for `symbol`, or `null` if not US-listed.
 *
 * A `null` result means the symbol isn't in EDGAR (typically non-US) — a clean
 * "unsupported" signal, distinct from a transport failure, which also yields `null`.
 */
export async function lookupCik(symbol: string): Promise<string | null> {
  try {
    const mapping = await tickerCikMap()
    return mapping.get(symbol.trim().toUpperCase()) ?? null
  } catch {
    return null
  }
}

/**
 * Test-only: reset the in-process CIK-map cache. Mirrors the Python suite's autouse
 * `sec_edgar._ticker_cik_map.cache_clear()` fixture so tests don't leak state.
 */
export function resetCikCacheForTests(): void {
  cikMapPromise = null
}
