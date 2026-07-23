# Financial Data API Plan — MVP for a Small Group

**Goal:** A financial web app for a small set of friends, running **free** through the MVP stage, built so it can **expand later**.
**Strategy:** Mix and match multiple APIs so each feature is served by whoever gives it away free *and* permits displaying data to end users.

> **Two rules that shaped every choice below**
> 1. **Development-only free tiers are disqualified.** NewsAPI.org and GNews free tiers block production/commercial use (localhost-only CORS). They are excluded.
> 2. **Displaying data to users can require a separate license** even when the endpoint is "free" (e.g. FMP). Free ≠ free-to-display.

_Terms, rate limits, and free/premium gating change often. Re-verify anything marked ⚠️ against the provider's live docs before committing. Last compiled: July 2026._

---

## Requirements

1. Global coverage (preferred, not mandatory)
2. Financial statements
3. Dividends
4. SEC filings
5. Filings sentiment
6. Company news
7. Press releases
8. Recommendation trends
9. Price target
10. Future estimates (per asset)
11. ETFs, indices & crypto — full coverage

---

## Provider Feature Matrix

**Legend:** ✅ Free & displayable · 💲 Paid tier required · ⚠️ Caveat (see notes) · ❌ Not offered · — N/A

| Feature | Finnhub | SEC EDGAR | Alpha Vantage | FMP | Twelve Data | CoinGecko | yfinance (Yahoo) | Marketaux |
|---|---|---|---|---|---|---|---|---|
| **Free tier limit** | 60 req/min | ~unlimited (fair use) | 25 req/day ⚠️ | 250 req/day | 800 req/day | Generous | Unofficial ⚠️ | 100 req/day |
| **Commercial / display OK** | ✅ (personal) ⚠️ | ✅ (public domain) | ⚠️ needs license | ⚠️ needs display license | ✅ | ✅ | ⚠️ ToS-gray | ✅ |
| **Global coverage** | 💲 (US on free) | ❌ US only | ⚠️ US-centric | 💲 (US on free) | ✅ | ✅ (crypto) | ✅ | ✅ |
| Financial statements | ✅ basic / 💲 detailed | ✅ (XBRL) | ✅ ⚠️ limit | 💲 | ⚠️ | — | ✅ ⚠️ | ❌ |
| Dividends | 💲 | ⚠️ (in filings) | ✅ ⚠️ limit | 💲 | ⚠️ | — | ✅ ⚠️ | ❌ |
| SEC filings | ✅ | ✅ | ❌ | 💲 | ❌ | — | ⚠️ | ❌ |
| Filings sentiment | 💲 | ⚠️ (raw text only) | ❌ | 💲 | ❌ | — | ❌ | ❌ |
| Company news | ✅ | ❌ | ✅ (w/ sentiment) | 💲 | ❌ | ⚠️ (crypto) | ⚠️ | ✅ |
| Press releases | 💲 | ⚠️ (8-K exhibits) | ❌ | 💲 | ❌ | — | ❌ | ⚠️ |
| Recommendation trends | ✅ | ❌ | ❌ | 💲 | ❌ | — | ✅ ⚠️ | ❌ |
| Price target | 💲 | ❌ | ❌ | 💲 ⚠️ | ❌ | — | ✅ ⚠️ | ❌ |
| Future estimates | 💲 | ❌ | ⚠️ (earnings only) | 💲 | ❌ | — | ✅ ⚠️ | ❌ |
| Crypto | ✅ | — | ✅ | 💲 | ✅ | ✅ | ✅ | — |
| ETF / index quotes | ⚠️ | ❌ | ⚠️ | 💲 | ✅ | — | ✅ ⚠️ | — |
| ETF / index holdings | 💲 | ❌ | ⚠️ | 💲 | ❌ | — | ⚠️ | — |

### Matrix notes
- **Finnhub** — Best single free tier for this list. Uniquely offers a native **filing-sentiment** endpoint (Loughran-McDonald word lists) and **recommendation trends**, but both, plus price targets, estimates, dividends, press releases, and international coverage, sit behind premium (~$11.99–$99.99/mo). Free tier is US-centric.
- **SEC EDGAR** — Free, official, public-domain, effectively unlimited (keep to ~10 req/s and set a User-Agent). US-listed only. Source of truth for filings + statements; raw filing text enables self-computed sentiment.
- **Alpha Vantage** — Has the data (fundamentals, dividends, news sentiment, earnings actual-vs-estimate) but the free tier was cut to **25 calls/day** — usable only as a tiny daily batch, not at runtime. No analyst price targets.
- **FMP** — Covers the entire list on paper *including* price targets and estimates, but **displaying/redistributing FMP data in an app requires a separate licensing agreement**, and analyst endpoints are above the free 250/day tier. "Later, if you pay," not an MVP option.
- **Twelve Data** — Best free tier for **global** quotes and ETF/index quotes (800 calls/day). Holdings not included.
- **CoinGecko** — Fully solves crypto for free. No equities.
- **yfinance** — Unofficial library scraping Yahoo. Fills the otherwise-impossible free gaps (**price targets, forward estimates**) plus dividends/statements/global. Against Yahoo's ToS, unauthenticated, can break without notice. Acceptable for a friends-only MVP; not for a commercial product.
- **Marketaux** — Clean free news + sentiment (100/day), good secondary news source.

---

## Per-Requirement Routing (recommended free source)

| # | Requirement | Primary free source | Fallback / notes |
|---|---|---|---|
| 1 | Global coverage | **Twelve Data** (800/day) | yfinance for long-tail tickers |
| 2 | Financial statements | **SEC EDGAR** `companyfacts` (XBRL) | Finnhub basic; yfinance for non-US |
| 3 | Dividends | **Tiingo** free / **yfinance** | EDGAR (messy) |
| 4 | SEC filings | **SEC EDGAR** | Finnhub free |
| 5 | Filings sentiment | **Self-compute** from EDGAR text (Loughran-McDonald) | — |
| 6 | Company news | **Finnhub** free (ticker-tagged) | Marketaux free |
| 7 | Press releases | **EDGAR 8-K exhibits** + wire RSS (PRNewswire/GlobeNewswire) | Company IR RSS |
| 8 | Recommendation trends | **Finnhub** free ✅ | yfinance |
| 9 | Price target | **yfinance** ⚠️ | (no clean official free source) |
| 10 | Future estimates | **yfinance** ⚠️ | Alpha Vantage earnings (25/day) |
| 11 | ETF / index / crypto | **CoinGecko** (crypto) + **Twelve Data** (ETF/index quotes) | Holdings remain a partial gap |

**Genuinely hard-to-get-free (accept as gaps or defer to paid):**
- **Price targets & forward estimates** — only reliably free via unofficial yfinance.
- **ETF / index holdings (constituents)** — quotes are easy free, holdings are not.
- **Non-US analyst data** — thin everywhere on free tiers.

---

## Architecture Principle (applies to all solutions)

**One backend · one normalized schema · one small scheduled job per source.**

The friends' app only ever talks to *your* backend. A scheduled job pulls each ticker's data from whichever source owns that field, normalizes it into your own shape, and caches it. This single pattern:

- Collapses everyone's rate limits (incl. Alpha Vantage's 25/day) into a manageable batch.
- Contains fragile sources — a broken yfinance call degrades **one field**, not the app.
- Makes swapping any provider later a **backend-only** change the UI never sees.

Store a provider-agnostic shape, e.g.: `symbol, source, as_of, payload_type, data{}` so no vendor's JSON leaks into the frontend.

---

## Proposed Solutions

Three options along different axes: **cheapest**, **simplest**, and **safest**.

### Solution 1 — Zero-Cost Mash (maximum coverage, $0)

Stitch together every free source to cover the full list at no cost.

| Layer | Source |
|---|---|
| News, filings, recommendation trends | Finnhub free |
| Statements, filings, press releases (8-K) | SEC EDGAR |
| Filings sentiment | Self-computed (EDGAR text + Loughran-McDonald) |
| Dividends | Tiingo free / yfinance |
| Price targets, forward estimates | yfinance |
| Crypto | CoinGecko |
| ETF/index quotes, global | Twelve Data free |

- **Cost:** $0
- **Pros:** Covers ~all 11 requirements free; no vendor lock-in.
- **Cons:** Largest integration surface; depends on fragile yfinance; ETF/index holdings still weak.
- **Best for:** Getting the full feature set in front of friends immediately with no budget.

### Solution 2 — Finnhub-Centric (fewest moving parts, cheap to scale)

Build everything on Finnhub's schema; supplement only crypto. Start free, flip to premium when ready.

| Phase | Setup |
|---|---|
| MVP (free) | Finnhub free (news, filings, recommendations, basic financials, crypto) + CoinGecko (crypto depth) |
| Scale (~$12+/mo) | Flip on Finnhub premium → unlocks price targets, estimates, dividends, filing sentiment, press releases, international |

- **Cost:** $0 now → ~$11.99–$99.99/mo later
- **Pros:** One vendor, one schema, minimal integration; clean, gradual upgrade; no ToS-gray dependencies.
- **Cons:** Full feature set costs money (though trivially cheap split among friends); ETF/index holdings still weak.
- **Best for:** Minimizing engineering effort and maintenance; willing to spend ~$12/mo eventually.

### Solution 3 — Official-Source-First (licensing-safe, no gray areas)

Lean on authoritative, unambiguously-licensed free sources; avoid ToS-gray scraping entirely; let the two hard features wait for a paid tier.

| Layer | Source |
|---|---|
| Statements, filings, press releases, sentiment | SEC EDGAR (+ self-computed sentiment) |
| News, recommendation trends | Finnhub free |
| Crypto | CoinGecko |
| ETF/index quotes, global | Twelve Data free |
| Price targets, forward estimates | **Deferred** → add via Finnhub premium when budget allows (no yfinance) |

- **Cost:** $0 (with items 9 & 10 deferred)
- **Pros:** No ToS-gray or display-license risk; authoritative data; cleanest path to a commercial product later.
- **Cons:** Ships without price targets/estimates until you pay; slightly less "complete" at launch.
- **Best for:** Anyone who might later charge, open up beyond friends, or wants zero licensing risk.

---

## At-a-Glance Comparison

| | Sol. 1 — Zero-Cost Mash | Sol. 2 — Finnhub-Centric | Sol. 3 — Official-First |
|---|---|---|---|
| Cost (MVP) | $0 | $0 | $0 |
| Cost (scaled) | $0 | ~$12+/mo | $0–$12/mo |
| Feature completeness at launch | Full | Partial → Full (paid) | Partial (targets/estimates deferred) |
| Integration effort | High | Low | Medium |
| Maintenance risk | High (yfinance) | Low | Low |
| Licensing risk | Medium (yfinance) | Low | None |
| Vendor lock-in | Low | Medium | Low |

**Suggested path:** Start with **Solution 1** to validate the app with friends at $0, structured behind the normalized-backend pattern so that graduating to **Solution 2 or 3** later is a backend swap — not a rewrite.

---

## Verification Checklist (re-confirm before building — these change)

- [ ] Finnhub free tier: current rate limit + which of your endpoints are free vs premium (check the ⭐ Premium badge on each live doc page)
- [ ] Finnhub commercial-use terms for your exact scenario (internal/friends vs paid product)
- [ ] Alpha Vantage free daily cap (was cut to 25/day)
- [ ] FMP display/redistribution licensing terms if you ever consider it
- [ ] Twelve Data free daily cap and global-exchange list
- [ ] CoinGecko free rate limits / attribution requirements
- [ ] yfinance reliability — treat as best-effort, isolate behind its own module
