# Company News (P1) Validation

**Date**: 2026-07-22
**Spec**: `.specs/features/company-news/spec.md` (P1 only — NEWS-01…10 + P1 edge cases; P2/NEWS-11…16 out of scope)
**Diff range**: `413c5e1..404d0dd` (`git diff develop...HEAD` surface)
**Verifier**: independent sub-agent (author ≠ verifier)

---

## Task Completion

All 7 commits in range land the full vertical slice (provider client, endpoint, frontend feature
folder, App wiring) with matching tests. No partial/blocked tasks found.

---

## Spec-Anchored Acceptance Criteria

| # | Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
|---|---|---|---|---|
| NEWS-01 | `GET /api/news/{symbol}` for a symbol with news → `200 {symbol, news:[...]}`, items have headline/source/url/datetime (ISO UTC) | exact fields + `Z`-suffixed ISO datetime | `backend/tests/test_api.py:701` `assert response.status_code == 200`; `:703` `assert body["symbol"] == "AAPL"`; `:704` headline list; `:706-707` source/url; `:709` `assert first["datetime"] == "2024-08-02T12:00:00Z"` | ✅ PASS |
| NEWS-02 | Items newest-first, ≤20, from last 30 days | order desc; cap exactly 20; 30-day window | sort: `backend/tests/test_finnhub_client.py:69` `assert [a.headline ...] == ["newest","middle","older"]`; endpoint order: `test_api.py:704`; cap: `test_api.py:734` `assert len(response.json()["news"]) == main._NEWS_LIMIT` (with 25 fed in); window: `test_finnhub_client.py:160-162` `assert (to - frm).days == 30` | ✅ PASS |
| NEWS-03 | Fresh (<30 min) cache → served, provider not called | provider call must not happen | `test_api.py:739-761`, `fail()` raiser wired to `fetch_company_news` (`:751-753`); `:759` `assert response.status_code == 200`; `:760` `assert ...["headline"] == "cached"` | ✅ PASS |
| NEWS-04 | No fresh cache → fetch, cache, return | normalized result returned AND persisted | `test_api.py:686-717`: fetch via monkeypatched provider, `:704` order asserted, `:711-717` re-reads via `store.read_payload` and asserts `row.source == "finnhub"`, `len(row.data["news"]) == 2` | ✅ PASS |
| NEWS-05 | Provider fails/unconfigured + cache exists → stale cache served | stale content returned, not empty | `test_api.py:765-789`: cache backdated past TTL (`:777-780`), provider returns `None` (`:783`); `:787-788` `assert response.json()["news"][0]["headline"] == "stale"` | ✅ PASS |
| NEWS-06 | Provider fails/unconfigured + no cache → `200 {news:[]}`, never 500 | status 200, empty list | `test_api.py:793-802`: `:800` `assert response.status_code == 200 # never a 500`; `:801` `assert response.json() == {"symbol": "AAPL", "news": []}` | ✅ PASS |
| NEWS-07 | Quiet/unknown/non-US symbol → `200 {news:[]}`, not 404 | status 200 (not 404), empty | `test_api.py:806-815`: provider returns `[]` (successful-empty, not `None`); `:814` `assert response.status_code == 200`; `:815` `assert response.json() == {"symbol": "ZZZZ", "news": []}` | ✅ PASS |
| NEWS-08 | Frontend renders headline as new-tab link (`rel="noopener noreferrer"`), source, relative time | exact `target`/`rel` attrs; text combines source + relative time | `frontend/src/features/news/News.test.tsx:41-52`: `:47` `toHaveAttribute('target','_blank')`; `:48` `toHaveAttribute('rel','noopener noreferrer')`; `:50-51` `getByText('Reuters · 2024-08-02')` etc. | ✅ PASS |
| NEWS-09 | Loading/errored/empty states render correctly; empty = exact copy | exact empty-state text "No recent news for this symbol." | `News.test.tsx:26-29` (loading), `:31-34` (error), `:36-39` `getByText(/no recent news for this symbol/i)` | ✅ PASS |
| NEWS-10 | Ticker change → panel refetches, shows new symbol's news | loading resets, then new symbol's data shown | `frontend/src/features/news/useNews.test.tsx:39-57`: rerender with `symbol: 'MSFT'` (`:50`); `:52-53` loading true / news null immediately after; `:55-56` resolves to `{symbol:'MSFT', news:[]}` | ✅ PASS |

**Status**: ✅ All 10/10 P1 ACs covered with spec-matching outcomes (no vague-assertion passes).

### Edge Cases (P1)

| Edge case | `file:line` + assertion | Result |
|---|---|---|
| Missing headline/url/timestamp → skip that item | `backend/tests/test_finnhub_client.py:84-98` `assert [a.headline for a in articles] == ["good"]` (3 malformed variants + 1 valid) | ✅ PASS |
| Duplicate `url` → de-dupe, keep newest | `test_finnhub_client.py:101-114` `assert len(articles)==1; articles[0].headline == "fresh"` | ✅ PASS |
| >20 items in-window → only newest 20 | `backend/tests/test_api.py:724-734` (25 fed, 20 returned) | ✅ PASS |
| `<1m/<1h/<24h/<30d/older` → `just now`/`Nm ago`/`Nh ago`/`Nd ago`/absolute date | `frontend/src/features/news/relativeTime.test.ts:15-33`, all 5 buckets individually asserted | ✅ PASS |
| Malformed `datetime` (frontend) → degrades to raw string, not "NaN"/crash | `relativeTime.test.ts:41-43` `expect(formatRelativeTime('not-a-date', now)).toBe('not-a-date')` | ✅ PASS |
| Provider unreachable (timeout) → log + return empty, not raise | `backend/tests/test_finnhub_client.py:135-139` (`test_http_error_returns_none`) exercises the same broad `except Exception` path via an HTTP error, but no test mocks a raised `requests.exceptions.Timeout`/`ConnectionError` specifically | ⚠️ Spec-precision gap — behavior is almost certainly correct (single catch-all `except Exception` at `backend/providers/finnhub_client.py:73-75` covers timeouts too), but the literal "timeout" scenario named in the spec has no dedicated test double distinguishing it from an HTTP-status failure |

---

## Discrimination Sensor

| # | File:line | Description | Killed? |
|---|---|---|---|
| a | `backend/providers/finnhub_client.py:94` | Dropped `reverse=True` from the sort | ✅ Killed — `test_finnhub_client.py::test_maps_fields_and_sorts_newest_first` failed (`['older','middle','newest'] == ['newest','middle','older']`) |
| b | `backend/main.py:527` | Changed cap `articles[:_NEWS_LIMIT]` → `articles[:5]` | ✅ Killed — `test_api.py::test_get_news_caps_at_limit` failed (`5 == 20`) |
| c | `frontend/src/features/news/relativeTime.ts:18` | `<1m` branch returns `'nowish'` instead of `'just now'` | ✅ Killed — 2 tests in `relativeTime.test.ts` failed ("just now" case + clock-skew case) |
| d | `frontend/src/features/news/News.tsx:34` | Removed `target="_blank"` | ✅ Killed — `News.test.tsx::lists each item as a headline link...` failed (`toHaveAttribute('target','_blank')`) |

**Sensor depth**: lightweight (4 targeted mutations, as specified)
**Result**: 4/4 killed — PASS ✅

All four mutations were reverted via `git checkout -- <file>` immediately after their run; `git status --porcelain` was re-confirmed empty for each touched file before proceeding to the next.

---

## Code Quality

| Principle | Status |
|---|---|
| Minimum code | ✅ — straight application of the existing provider→cache-aside→feature-folder pattern, no extra abstractions |
| Surgical changes | ✅ — only the listed implementation/test files touched (per diffstat) |
| No scope creep | ✅ — P2 (browsing/pagination) correctly left unbuilt; `_NEWS_LIMIT`/`NEWS_TTL` match spec defaults (20, 30 min) |
| Matches patterns | ✅ — mirrors `sec_edgar.py` provider shape, `DividendsResponse`/`FilingsResponse` model shape, `Dividends`/`Filings` panel conventions |
| Spec-anchored outcome check (asserted values match spec) | ✅ — see table above; only the timeout edge case is a precision gap, not a failure |
| Per-layer Coverage Expectation met | ✅ — provider: 1:1 with normalization rules (skip/dedupe/sort/keyless/HTTP-error/shape-error); endpoint: happy + fresh-cache + stale-cache + no-cache-empty + quiet-symbol + cap, i.e. happy+edge+error for the one route in scope |
| Every test maps to a spec requirement — no unclaimed tests | ✅ — every backend/frontend news test corresponds to a NEWS-0x criterion or a listed P1 edge case |
| Documented guidelines followed | `CLAUDE.md` (feature-folder frontend structure, `@/` alias, vendored-shadcn no-touch, cache-aside via `store.py`); design's own `Risks & Concerns` table (None-vs-[] cache-safety) is itself tested at `test_api.py:765-789` |

---

## Gate Check

- **Backend gate**: `cd backend && source venv/Scripts/activate && python -m pytest -q` → exit 0, **86 passed**, 0 failed
- **Frontend gate**: `cd frontend && npm test` → **150 passed, 1 failed** (27 test files: 26 passed, 1 failed)
  - The 1 failure is `Dividends.test.tsx > renders the mini bar chart` — the documented pre-existing flake (lazy Recharts/Suspense under full-suite concurrency), confirmed in `context.md` "Surfaced Issues" as present on develop baseline, unrelated to #38. No other test failed.
  - All news tests (relativeTime, api, useNews, News — 4 files) and `App.test.tsx` passed.
- **Lint**: `npm run lint` → exit 0, no output (clean)
- **Typecheck**: `npm run typecheck` (`tsc -b`) → exit 0, no output (clean)

---

## Fix Plans

None — no gaps required a fix task. The one ⚠️ item (timeout-specific test double) is a minor test-precision note, not a functional defect: the code's single `except Exception` block already covers `requests.exceptions.Timeout` identically to the HTTP-error path that *is* tested, so behavior is correct; only the test's specificity to the literal "timeout" wording is thin. Not blocking; optional follow-up: add a `requests.exceptions.Timeout`-raising fake in `test_finnhub_client.py` for literal fidelity to the edge case wording.

---

## Requirement Traceability Update

| Requirement | Previous Status | New Status |
|---|---|---|
| NEWS-01 | Design/Pending | ✅ Verified |
| NEWS-02 | Design/Pending | ✅ Verified |
| NEWS-03 | Design/Pending | ✅ Verified |
| NEWS-04 | Design/Pending | ✅ Verified |
| NEWS-05 | Design/Pending | ✅ Verified |
| NEWS-06 | Design/Pending | ✅ Verified |
| NEWS-07 | Design/Pending | ✅ Verified |
| NEWS-08 | Design/Pending | ✅ Verified |
| NEWS-09 | Design/Pending | ✅ Verified |
| NEWS-10 | Design/Pending | ✅ Verified |
| NEWS-11…16 (P2) | Deferred (not #38) | Unchanged — out of scope for this validation |

---

## Summary

**Overall**: ✅ Ready

**Spec-anchored check**: 10/10 P1 ACs matched spec outcome; 1 P1 edge case flagged as a minor ⚠️ spec-precision gap (timeout-specific mock absent, though behaviorally covered by the shared exception path)
**Sensor**: 4/4 mutations killed
**Gate**: 86 backend passed / 0 failed; 150 frontend passed / 1 failed (known pre-existing flake, unrelated to #38); lint clean; typecheck clean

**What works**: Full P1 vertical slice — best-effort Finnhub client (skip-malformed, de-dupe-by-url, newest-first sort, keyless/HTTP/shape-error → `None`), cache-aside endpoint (fresh/stale/no-cache/quiet-symbol/cap-at-20, `None` never overwrites cache), and the frontend panel (loading/error/empty/list states, new-tab links with `rel`, relative-time buckets, refetch on ticker change) — all independently verified against the spec's exact wording, not just "an assertion exists."

**Issues found**: None blocking. Optional: strengthen the timeout edge-case test with an explicit `requests.exceptions.Timeout`-raising double for literal spec-wording fidelity.

**Next steps**: None required to ship #38. Working tree confirmed clean of all verifier-introduced mutations.
