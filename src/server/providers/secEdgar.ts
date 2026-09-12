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
import * as cheerio from 'cheerio'
import { settings } from '../config'
import { fetchJson, fetchWithTimeout } from '../httpClient'
import { installSecEdgarMocks } from '../mock-data/secEdgar'
import { logProviderError } from '../logger'
import { createProviderRateLimit } from '../rateLimit'

const PROVIDER = 'secEdgar'

// Heuristic rate-limit detection (REQ-pcrl-006): SEC EDGAR has no hard rate limit (fair-
// use User-Agent policy only), so a streak of consecutive failures stands in for one.
// Keyed per endpoint, for the same reason yahooFinance.ts is — these endpoints differ
// widely in call volume, and a busy healthy one would otherwise mask a throttled quiet one.
const OP_COMPANY_FACTS = 'companyFacts'
const OP_TICKERS = 'tickers'
const OP_SUBMISSIONS = 'submissions'
const OP_FILING_DOC = 'filingDocument'

const rateLimit = createProviderRateLimit(PROVIDER)

/** Whether SEC EDGAR currently looks throttled — for `op` if given, else across every op. */
export function isSecEdgarLikelyRateLimited(op?: string): boolean {
  return rateLimit.isLikelyRateLimited(op)
}

/** Test-only: reset the in-process rate-limit streaks so tests don't leak state. */
export function resetSecEdgarRateLimitTrackerForTests(): void {
  rateLimit.resetForTests()
}

// SEC endpoints. The ticker→CIK map lives on www.sec.gov; XBRL facts + submissions on
// data.sec.gov; filing documents are served from the www.sec.gov Archives.
export const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'
const COMPANYFACTS_URL = 'https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json'
const SUBMISSIONS_URL = 'https://data.sec.gov/submissions/CIK{cik}.json'
const ARCHIVES_URL = 'https://www.sec.gov/Archives/edgar/data/{cik}/{accession}/{document}'

// How many periods (columns) to keep per statement section, most-recent first.
const MAX_ANNUAL = 6
const MAX_QUARTERLY = 6

// Cap on filing-document bytes downloaded before parsing. A 10-K primary document can be
// many MB; sentiment converges long before then, so per-request memory/latency is bounded.
const FILING_TEXT_MAX_BYTES = 5_000_000

// How many recent filings to keep, most-recent first. We keep EDGAR's whole "recent"
// block (roughly the last year / ~1000 filings) so the endpoint can filter it
// server-side and still reliably surface the sparse report forms (10-K/10-Q/8-K) amid
// Form 4 noise; the API applies its own display cap.
export const MAX_FILINGS = 1000

export interface Filing {
  form: string // form type, e.g. "10-K", "10-Q", "8-K"
  filedDate: string // ISO date (YYYY-MM-DD) the filing was submitted to EDGAR
  url: string // direct link to the primary document (or the filing index if absent)
  accession: string // EDGAR accession number, e.g. "0000320193-24-000081" (stable filing id)
}

// --- Statement normalization -----------------------------------------------------
//
// Normalized statements for one company: three tables, each `{annual, quarterly}`,
// where a *section* is `{periods: [isoDate, ...], lineItems: [lineItem, ...]}` and a
// *line item* is `{label, concept, unit, values: {isoDate: number}}`. Plain
// JSON-serializable objects that drop straight into the cache store and API response.

export interface LineItem {
  label: string
  concept: string
  unit: string
  values: Record<string, number>
}

export interface StatementSection {
  periods: string[]
  lineItems: LineItem[]
}

export interface StatementTable {
  annual: StatementSection
  quarterly: StatementSection
}

export interface Statements {
  income: StatementTable
  balance: StatementTable
  cashFlow: StatementTable
}

// Each spec is (label, [candidate us-gaap concepts], unit). Companies tag the same
// economic line with different concepts over time, so candidates are tried in order and
// the first that yields data wins. `duration` items (income / cash-flow) span a period
// (start→end); `instant` items (balance sheet) are a point-in-time snapshot (end only).

const INCOME_ITEMS: ReadonlyArray<readonly [string, readonly string[], string]> = [
  [
    'Revenue',
    ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    'USD',
  ],
  ['Cost of Revenue', ['CostOfRevenue', 'CostOfGoodsAndServicesSold'], 'USD'],
  ['Gross Profit', ['GrossProfit'], 'USD'],
  ['R&D Expense', ['ResearchAndDevelopmentExpense'], 'USD'],
  ['Operating Income', ['OperatingIncomeLoss'], 'USD'],
  ['Income Tax', ['IncomeTaxExpenseBenefit'], 'USD'],
  ['Net Income', ['NetIncomeLoss'], 'USD'],
  ['EPS (Diluted)', ['EarningsPerShareDiluted'], 'USD/shares'],
]

const BALANCE_ITEMS: ReadonlyArray<readonly [string, readonly string[], string]> = [
  ['Total Assets', ['Assets'], 'USD'],
  ['Current Assets', ['AssetsCurrent'], 'USD'],
  ['Cash & Equivalents', ['CashAndCashEquivalentsAtCarryingValue'], 'USD'],
  ['Total Liabilities', ['Liabilities'], 'USD'],
  ['Current Liabilities', ['LiabilitiesCurrent'], 'USD'],
  ["Stockholders' Equity", ['StockholdersEquity'], 'USD'],
  ['Retained Earnings', ['RetainedEarningsAccumulatedDeficit'], 'USD'],
]

const CASH_FLOW_ITEMS: ReadonlyArray<readonly [string, readonly string[], string]> = [
  ['Operating Cash Flow', ['NetCashProvidedByUsedInOperatingActivities'], 'USD'],
  ['Investing Cash Flow', ['NetCashProvidedByUsedInInvestingActivities'], 'USD'],
  ['Financing Cash Flow', ['NetCashProvidedByUsedInFinancingActivities'], 'USD'],
  ['Capital Expenditure', ['PaymentsToAcquirePropertyPlantAndEquipment'], 'USD'],
  ['Dividends Paid', ['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends'], 'USD'],
]

interface XbrlFactEntry {
  start?: unknown
  end?: unknown
  val?: unknown
  form?: unknown
  filed?: unknown
}

type UsGaapFacts = Record<string, { units?: Record<string, XbrlFactEntry[]> }>

/**
 * Split raw XBRL fact entries into annual and quarterly period→value maps.
 *
 * Entries are consumed in `filed` order so that a later (possibly restated) filing
 * overwrites an earlier value for the same period end. Classification:
 *
 * - duration facts (income / cash-flow): annual if the start→end span is ~a year and
 *   filed on a 10-K; quarterly if ~a quarter and filed on a 10-Q.
 * - instant facts (balance sheet): 10-K → annual snapshot, 10-Q → quarterly snapshot.
 *
 * Q4 has no standalone 10-Q, so quarterly duration series show Q1–Q3 (a known EDGAR
 * limitation, acceptable for the MVP). Only domestic forms (10-K / 10-Q) are recognized;
 * foreign private issuers that report on 20-F / 40-F resolve to no periods here.
 */
function periodsFromEntries(
  entries: XbrlFactEntry[],
  duration: boolean,
): [Record<string, number>, Record<string, number>] {
  const annual: Record<string, number> = {}
  const quarterly: Record<string, number> = {}

  const sorted = [...entries].sort((a, b) => {
    const fa = typeof a.filed === 'string' ? a.filed : ''
    const fb = typeof b.filed === 'string' ? b.filed : ''
    return fa < fb ? -1 : fa > fb ? 1 : 0
  })

  for (const entry of sorted) {
    const end = entry.end
    const val = entry.val
    const form = typeof entry.form === 'string' ? entry.form : ''
    if (end === undefined || end === null || val === undefined || val === null) continue
    if (typeof end !== 'string' || typeof val !== 'number') continue

    if (duration) {
      const start = entry.start
      if (!start || typeof start !== 'string') continue
      const startDate = new Date(`${start}T00:00:00.000Z`)
      const endDate = new Date(`${end}T00:00:00.000Z`)
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) continue
      const spanDays = (endDate.getTime() - startDate.getTime()) / 86_400_000
      if (spanDays > 300 && form.startsWith('10-K')) {
        annual[end] = val
      } else if (spanDays > 60 && spanDays < 130 && form.startsWith('10-Q')) {
        quarterly[end] = val
      }
    } else {
      if (form.startsWith('10-K')) {
        annual[end] = val
      } else if (form.startsWith('10-Q')) {
        quarterly[end] = val
      }
    }
  }

  return [annual, quarterly]
}

/** Return [annual, quarterly, unit] period→value maps for the first concept with data. */
function resolveLineItem(
  usGaap: UsGaapFacts,
  concepts: readonly string[],
  unit: string,
  duration: boolean,
): [Record<string, number>, Record<string, number>, string] {
  for (const concept of concepts) {
    const entries = usGaap[concept]?.units?.[unit]
    if (!entries || entries.length === 0) continue
    const [annual, quarterly] = periodsFromEntries(entries, duration)
    if (Object.keys(annual).length > 0 || Object.keys(quarterly).length > 0) {
      return [annual, quarterly, unit]
    }
  }
  return [{}, {}, unit]
}

function lineItem(
  label: string,
  concepts: readonly string[],
  unit: string,
  values: Record<string, number>,
): LineItem {
  // `concept` records which candidate resolved, for traceability/debugging.
  return { label, concept: concepts[0], unit, values }
}

/**
 * Trim every line item to the union's most-recent `maxPeriods` columns.
 *
 * The column set is the union of all line items' period dates (line items don't all
 * cover the same periods), sorted most-recent first and capped at `maxPeriods`.
 */
function section(lineItems: LineItem[], maxPeriods: number): StatementSection {
  const allPeriods = [...new Set(lineItems.flatMap((item) => Object.keys(item.values)))]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, maxPeriods)
  const kept = new Set(allPeriods)
  const trimmed = lineItems
    .map((item) => ({
      ...item,
      values: Object.fromEntries(
        Object.entries(item.values).filter(([period]) => kept.has(period)),
      ),
    }))
    // Drop line items left with no value inside the kept window.
    .filter((item) => Object.keys(item.values).length > 0)
  return { periods: allPeriods, lineItems: trimmed }
}

/** Build a `{annual, quarterly}` table from `specs` against the us-gaap facts. */
function buildTable(
  usGaap: UsGaapFacts,
  specs: ReadonlyArray<readonly [string, readonly string[], string]>,
  duration: boolean,
): StatementTable {
  const annualItems: LineItem[] = []
  const quarterlyItems: LineItem[] = []
  for (const [label, concepts, unit] of specs) {
    const [annual, quarterly, resolvedUnit] = resolveLineItem(usGaap, concepts, unit, duration)
    if (Object.keys(annual).length > 0)
      annualItems.push(lineItem(label, concepts, resolvedUnit, annual))
    if (Object.keys(quarterly).length > 0)
      quarterlyItems.push(lineItem(label, concepts, resolvedUnit, quarterly))
  }
  return {
    annual: section(annualItems, MAX_ANNUAL),
    quarterly: section(quarterlyItems, MAX_QUARTERLY),
  }
}

/** True if a table has at least one line item in either the annual or quarterly section. */
function hasAnyData(table: StatementTable): boolean {
  return table.annual.lineItems.length > 0 || table.quarterly.lineItems.length > 0
}

/**
 * Fetch and normalize `companyfacts` for `cik`, or `null` if unavailable.
 *
 * Best-effort: a transport/parse failure returns `null`. An empty result (no
 * recognizable us-gaap facts) also returns `null` so the caller can report "no
 * statement data" rather than an empty table.
 */
export async function fetchStatements(cik: string): Promise<Statements | null> {
  const facts = (await _internal.httpGetJson(COMPANYFACTS_URL.replace('{cik}', cik))) as {
    facts?: { 'us-gaap'?: UsGaapFacts }
  } | null
  if (!facts) {
    rateLimit.recordFailure(OP_COMPANY_FACTS)
    return null
  }
  rateLimit.recordSuccess(OP_COMPANY_FACTS)

  const usGaap = facts.facts?.['us-gaap']
  if (!usGaap || Object.keys(usGaap).length === 0) return null

  const income = buildTable(usGaap, INCOME_ITEMS, true)
  const balance = buildTable(usGaap, BALANCE_ITEMS, false)
  const cashFlow = buildTable(usGaap, CASH_FLOW_ITEMS, true)

  // If nothing at all resolved (annual or quarterly, across every table), treat as no
  // data — e.g. a foreign filer that reports on 20-F/40-F rather than 10-K/10-Q.
  if (![income, balance, cashFlow].some(hasAnyData)) return null

  return { income, balance, cashFlow }
}

// SEC blocks requests without a descriptive User-Agent. Prefer the configured one; fall
// back to a generic identifier so the feature still works in dev without config.
const DEFAULT_USER_AGENT = 'finthesis-mvp (set SEC_EDGAR_USER_AGENT to your contact)'

function headers(accept = 'application/json'): Record<string, string> {
  return {
    'User-Agent': settings.secEdgarUserAgent || DEFAULT_USER_AGENT,
    Accept: accept,
  }
}

// companyfacts payloads are large but not slow, so the shared default timeout applies.
async function httpGetJson(url: string): Promise<unknown | null> {
  return fetchJson(url, { headers: headers() })
}

/**
 * GET `url` and return its decoded body text (capped at `FILING_TEXT_MAX_BYTES`), or
 * `null` on any transport failure. SEC filing documents are always UTF-8 in practice.
 */
async function httpGetText(url: string): Promise<string | null> {
  const response = await fetchWithTimeout(url, { headers: headers('text/html') })
  if (response === null || !response.body) return null
  try {
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.length
      if (total >= FILING_TEXT_MAX_BYTES) {
        await reader.cancel()
        break
      }
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf-8')
  } catch (err) {
    logProviderError(PROVIDER, 'httpGetText failed', err)
    return null
  }
}

// The single network choke point(s) this module calls through, held on a mutable object
// so tests can replace them (mirrors the Python suite's `monkeypatch.setattr(sec_edgar,
// "_http_get_json", ...)` / `monkeypatch.setattr(sec_edgar.requests, "get", ...)`
// convention — an ESM `export function` binding can't be reassigned by a spy from
// outside the module the way Python's attribute patching can).
export const _internal = { httpGetJson, httpGetText }

if (settings.mockProviders) {
  installSecEdgarMocks(_internal)
}

// Internal: signals the CIK map couldn't be loaded so the module-scope cache never
// memoizes an empty map — a later call retries the fetch.
class TransientEmptyMapError extends Error {}

let cikMapPromise: Promise<Map<string, string>> | null = null

async function loadTickerCikMap(): Promise<Map<string, string>> {
  const raw = (await _internal.httpGetJson(TICKERS_URL)) as Record<
    string,
    { ticker?: unknown; cik_str?: unknown }
  > | null
  if (!raw) {
    rateLimit.recordFailure(OP_TICKERS)
    throw new TransientEmptyMapError()
  }
  rateLimit.recordSuccess(OP_TICKERS)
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
  } catch (err) {
    logProviderError(PROVIDER, 'lookupCik failed', err)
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

/** True if `value` is a well-formed, real `YYYY-MM-DD` calendar date. */
function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/**
 * Build the public Archives URL for a filing's primary document.
 *
 * The Archives path uses the CIK without leading zeros and the accession number with
 * its dashes stripped. When the primary document is unknown, this links to the filing's
 * index folder (a trailing slash) so the user still lands on the filing.
 */
function filingUrl(cik: string, accession: string, document: string): string {
  const cikInt = Number(cik) // cik is zero-padded 10-digit; the Archives path drops the padding
  const folder = accession.replace(/-/g, '')
  return ARCHIVES_URL.replace('{cik}', String(cikInt))
    .replace('{accession}', folder)
    .replace('{document}', document)
}

/**
 * Fetch and normalize `cik`'s recent SEC filings, most-recent first, or `null`.
 *
 * Reads EDGAR's `submissions` payload, whose `filings.recent` block stores each field as
 * a parallel array (form[i] pairs with filingDate[i], accessionNumber[i], ...). Those are
 * zipped into `Filing` records with a direct document URL per filing.
 *
 * Best-effort: a transport/parse failure returns `null`. An empty or malformed `recent`
 * block also returns `null` so the caller reports "no filings" rather than an empty list.
 */
export async function fetchFilings(cik: string): Promise<Filing[] | null> {
  const data = (await _internal.httpGetJson(SUBMISSIONS_URL.replace('{cik}', cik))) as {
    filings?: {
      recent?: {
        form?: unknown[]
        filingDate?: unknown[]
        accessionNumber?: unknown[]
        primaryDocument?: unknown[]
      }
    }
  } | null
  if (!data) {
    rateLimit.recordFailure(OP_SUBMISSIONS)
    return null
  }
  rateLimit.recordSuccess(OP_SUBMISSIONS)

  const recent = data.filings?.recent ?? {}
  const forms = recent.form
  const dates = recent.filingDate
  const accessions = recent.accessionNumber
  // `primaryDocument` should be parallel to the rest, but tolerate it being short/missing
  // rather than raising — a filing with no primary doc still links to its index folder.
  const documents = recent.primaryDocument ?? []
  if (!forms || !dates || !accessions) return null

  const filings: Filing[] = []
  for (let i = 0; i < forms.length; i++) {
    // The arrays are meant to be parallel, but a short array, an unparseable date, or a
    // null/non-string value in any required field must skip that row rather than raise —
    // best-effort per this module's contract (the endpoint must never 500 on bad data).
    const form = forms[i]
    const rawDate = dates[i]
    const accession = accessions[i]
    if (typeof form !== 'string' || typeof accession !== 'string') continue
    if (typeof rawDate !== 'string' || !isValidIsoDate(rawDate)) continue

    const documentRaw = i < documents.length ? documents[i] : ''
    // A missing/null primary document links to the filing's index folder instead.
    const document = typeof documentRaw === 'string' ? documentRaw : ''
    filings.push({ form, filedDate: rawDate, url: filingUrl(cik, accession, document), accession })
    if (filings.length >= MAX_FILINGS) break
  }

  return filings.length > 0 ? filings : null
}

/**
 * Fetch a filing document at `url` and return its visible text, or `null` if unavailable.
 *
 * Downloads at most `FILING_TEXT_MAX_BYTES` (10-K documents can be many MB) and strips
 * HTML tags via cheerio so callers get plain narrative text to score — equivalent to the
 * Python module's BeautifulSoup `get_text(separator=" ")`. Best-effort like the rest of
 * this module: any transport/parse failure returns `null` rather than throwing.
 */
export async function fetchFilingText(url: string): Promise<string | null> {
  const html = await _internal.httpGetText(url)
  if (!html) {
    rateLimit.recordFailure(OP_FILING_DOC)
    return null
  }
  rateLimit.recordSuccess(OP_FILING_DOC)

  try {
    const $ = cheerio.load(html)
    // Drop script/style so their contents don't leak into the scored word counts.
    $('script, style').remove()

    // Join every text node with a space, mirroring BeautifulSoup's
    // `get_text(separator=" ")` (cheerio's own `.text()` concatenates with no
    // separator, which would glue adjacent elements' words together).
    const parts: string[] = []
    $('*').each((_, el) => {
      $(el)
        .contents()
        .each((_, node) => {
          if (node.type === 'text' && 'data' in node && node.data) {
            parts.push(node.data)
          }
        })
    })
    const text = parts.join(' ')
    return text || null
  } catch (err) {
    logProviderError(PROVIDER, 'fetchFilingText parse failed', err)
    return null
  }
}
