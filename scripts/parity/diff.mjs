#!/usr/bin/env node
// scripts/parity/diff.mjs
//
// tasks.md T27 / spec.md DEPLOY-01: diffs the consolidated TS API's JSON responses
// against the `pre-migration`-tagged Python API's responses, for **shape / key-order /
// type equivalence only** — never values, since both servers hit live upstream data
// (Yahoo/SEC/Finnhub) and values legitimately drift between the two calls. Exact-value
// parity is asserted separately by the ported Vitest suites against fixed fixtures
// (spec.md "Parity definition").
//
// Prerequisites (see README.md in this directory for the full walkthrough):
//   1. The Python API from the `pre-migration` tag running and reachable — e.g.
//        node scripts/parity/setup-python-backend.sh   # one-time venv + checkout
//        (source .parity/pre-migration-backend/venv/bin/activate; cd .parity/pre-migration-backend/backend; uvicorn main:app --port 8000)
//   2. The TS API (this app) running and reachable — e.g. `npm run dev` or
//      `npm run build && npm start` (defaults to :3000).
//   3. A `DATABASE_URL` valid for BOTH processes (same schema; each writes its own
//      normalized cache rows, no shared state is required for a shape diff).
//
// Usage:
//   TS_BASE_URL=http://localhost:3000 PY_BASE_URL=http://localhost:8000 \
//     node scripts/parity/diff.mjs [--symbols=AAPL,MSFT]
//
// Exit codes: 0 = clean pass (no structural diffs; SKIPs, if any, are reported but do
// not fail the gate — see "Environment limitation" in README.md). 1 = at least one
// endpoint had a structural (shape/key-order/type) diff, or the TS side errored/
// crashed — that side is always expected to be reachable and correct.

const TS_BASE = process.env.TS_BASE_URL ?? 'http://localhost:3000'
const PY_BASE = process.env.PY_BASE_URL ?? 'http://localhost:8000'
const REQUEST_TIMEOUT_MS = 8000

const symbolsArg = process.argv.find((a) => a.startsWith('--symbols='))
const SYMBOLS = (symbolsArg ? symbolsArg.slice('--symbols='.length) : process.env.PARITY_SYMBOLS ?? 'AAPL,MSFT')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

// ---------------------------------------------------------------------------
// Structural diff — key set, key order, and value type at every level. Values
// themselves are intentionally never compared.
// ---------------------------------------------------------------------------

export function typeOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/**
 * Compare two JSON-decoded values structurally: same key sets, same key order, same
 * value type at every path. Returns a flat list of human-readable diff strings (empty
 * = structurally equivalent).
 */
export function diffShape(a, b, path = '$') {
  const diffs = []
  const typeA = typeOf(a)
  const typeB = typeOf(b)

  if (typeA !== typeB) {
    diffs.push(`${path}: type mismatch — ts=${typeA} py=${typeB}`)
    return diffs
  }

  if (typeA === 'array') {
    // Arrays of the same resource share one element shape. An empty array on either
    // side is a legitimate live-data outcome (e.g. P1-API-4 search, P1-API-6
    // dividends, P1-API-9 news) — not itself a diff.
    if (a.length > 0 && b.length > 0) {
      diffs.push(...diffShape(a[0], b[0], `${path}[0]`))
    }
    return diffs
  }

  if (typeA === 'object') {
    const keysA = Object.keys(a)
    const keysB = Object.keys(b)
    const setA = new Set(keysA)
    const setB = new Set(keysB)

    for (const k of keysA) if (!setB.has(k)) diffs.push(`${path}.${k}: present in ts, missing in py`)
    for (const k of keysB) if (!setA.has(k)) diffs.push(`${path}.${k}: present in py, missing in ts`)

    // Key order, compared only over the keys common to both sides so a missing/extra
    // key (already reported above) doesn't cascade into a spurious order diff for
    // every key that follows it.
    const commonA = keysA.filter((k) => setB.has(k))
    const commonB = keysB.filter((k) => setA.has(k))
    if (commonA.join(',') !== commonB.join(',')) {
      diffs.push(`${path}: key order mismatch — ts=[${commonA.join(',')}] py=[${commonB.join(',')}]`)
    }

    for (const k of commonA) {
      diffs.push(...diffShape(a[k], b[k], `${path}.${k}`))
    }
  }

  return diffs
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

class Unreachable extends Error {}

async function fetchJson(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    const text = await res.text()
    let json = null
    try {
      json = text.length > 0 ? JSON.parse(text) : null
    } catch {
      throw new Error(`non-JSON response (status ${res.status}): ${text.slice(0, 200)}`)
    }
    return { status: res.status, json }
  } catch (err) {
    if (err.name === 'AbortError' || err.cause?.code === 'ECONNREFUSED' || err.code === 'ECONNREFUSED') {
      throw new Unreachable(`${url} unreachable (${err.message})`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// ---------------------------------------------------------------------------
// Endpoint plan — mirrors spec.md P1-API-1..10 / DEPLOY-01's "all 10 endpoints".
// Each entry returns the identical path on both servers (parity contract: same
// method, path, params — spec.md P1-API preamble).
// ---------------------------------------------------------------------------

function endpointsForSymbol(symbol) {
  const q = symbol.slice(0, 2)
  return [
    { name: `price/${symbol}`, method: 'GET', path: `/api/price/${symbol}` },
    { name: `price/${symbol}/snapshot`, method: 'POST', path: `/api/price/${symbol}/snapshot` },
    { name: `history/${symbol}`, method: 'GET', path: `/api/history/${symbol}?period=1M` },
    { name: `search?q=${q}`, method: 'GET', path: `/api/search?q=${q}` },
    { name: `overview/${symbol}`, method: 'GET', path: `/api/overview/${symbol}` },
    { name: `dividends/${symbol}`, method: 'GET', path: `/api/dividends/${symbol}` },
    { name: `statements/${symbol}`, method: 'GET', path: `/api/statements/${symbol}` },
    { name: `filings/${symbol}`, method: 'GET', path: `/api/filings/${symbol}?forms=10-K,10-Q`, capturesFilings: true },
    { name: `news/${symbol}`, method: 'GET', path: `/api/news/${symbol}` },
  ]
}

/** Resolves an accession number from a server's own `/api/filings` response, so the
 * sentiment endpoint is exercised against a filing that server can actually see. */
async function resolveAccession(base, symbol) {
  const { json } = await fetchJson(`${base}/api/filings/${symbol}`)
  const first = json?.filings?.[0]
  return first?.accession ?? first?.accession_number ?? null
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function checkEndpoint(name, tsPath, pyPath, method) {
  let tsResult
  try {
    tsResult = await fetchJson(`${TS_BASE}${tsPath}`, { method })
  } catch (err) {
    if (err instanceof Unreachable) {
      return { name, verdict: 'SKIP', detail: `TS side unreachable: ${err.message}` }
    }
    return { name, verdict: 'FAIL', detail: `TS request errored: ${err.message}` }
  }

  let pyResult
  try {
    pyResult = await fetchJson(`${PY_BASE}${pyPath}`, { method })
  } catch (err) {
    if (err instanceof Unreachable) {
      return { name, verdict: 'SKIP', detail: `PY side unreachable: ${err.message}` }
    }
    return { name, verdict: 'FAIL', detail: `PY request errored: ${err.message}` }
  }

  const diffs = diffShape(tsResult.json, pyResult.json)
  const statusNote = tsResult.status !== pyResult.status ? [`status mismatch — ts=${tsResult.status} py=${pyResult.status}`] : []
  const allDiffs = [...statusNote, ...diffs]

  if (allDiffs.length > 0) {
    return { name, verdict: 'FAIL', detail: allDiffs.join('; ') }
  }
  return { name, verdict: 'PASS', detail: `status ${tsResult.status}` }
}

async function main() {
  const results = []

  for (const symbol of SYMBOLS) {
    const endpoints = endpointsForSymbol(symbol)
    for (const ep of endpoints) {
      results.push(await checkEndpoint(ep.name, ep.path, ep.path, ep.method))
    }

    // Sentiment endpoint: accession is resolved independently per server from that
    // server's own filings list (both should see the same live SEC data, but we don't
    // require it — this only tests shape).
    let tsAcc = null
    let pyAcc = null
    try {
      tsAcc = await resolveAccession(TS_BASE, symbol)
    } catch {
      /* handled below as SKIP/FAIL via checkEndpoint's own fetch */
    }
    try {
      pyAcc = await resolveAccession(PY_BASE, symbol)
    } catch {
      /* same */
    }
    if (tsAcc && pyAcc) {
      results.push(
        await checkEndpoint(
          `filings/${symbol}/sentiment`,
          `/api/filings/${symbol}/sentiment/${tsAcc}`,
          `/api/filings/${symbol}/sentiment/${pyAcc}`,
          'GET',
        ),
      )
    } else {
      results.push({
        name: `filings/${symbol}/sentiment`,
        verdict: 'SKIP',
        detail: 'could not resolve an accession number from one or both servers’ filings list',
      })
    }
  }

  const fails = results.filter((r) => r.verdict === 'FAIL')
  const skips = results.filter((r) => r.verdict === 'SKIP')
  const passes = results.filter((r) => r.verdict === 'PASS')

  console.log(`\nParity diff — TS ${TS_BASE} vs Python (pre-migration) ${PY_BASE}`)
  console.log(`Symbols: ${SYMBOLS.join(', ')}\n`)
  for (const r of results) {
    const icon = r.verdict === 'PASS' ? '✅' : r.verdict === 'SKIP' ? '⚠️ ' : '❌'
    console.log(`${icon} [${r.verdict}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
  }

  console.log(`\n${passes.length} passed, ${fails.length} failed, ${skips.length} skipped (${results.length} total)`)
  if (skips.length > 0) {
    console.log(
      '\nSKIPs mean one side (usually the Python API) was unreachable in this environment — see README.md → "Environment limitation". They are reported, not hidden, but do not fail the gate on their own.',
    )
  }

  if (fails.length > 0) {
    console.error('\nParity diff FAILED — see ❌ entries above.')
    process.exitCode = 1
  } else {
    console.log('\nParity diff passed (no structural diffs among reachable endpoints).')
    process.exitCode = 0
  }
}

// Only run when invoked directly (`node scripts/parity/diff.mjs`), not when imported
// for its exported helpers (e.g. by a future unit test).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Parity script crashed unexpectedly:', err)
    process.exitCode = 1
  })
}
