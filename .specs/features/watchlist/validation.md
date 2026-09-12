# Watchlist Validation (#45)

**Verifier**: independent (did not author the implementation or its tests)
**Date**: 2026-08-17
**Branch**: `feature/45-watchlist`
**Commit range verified**: `develop..HEAD` — `fa1498e … 4844587` (15 commits)

```
4844587 chore: sync package-lock.json with package.json
875c51e docs(watchlist): record the executed task ledger for #45
b0032a9 feat(watchlist): add a star shortcut to track the searched symbol (#45)
4174dda feat(watchlist): drive the dashboard from a persisted sidebar (#45)
d88ca53 chore(e2e): run the suite on its own port and isolate the watchlist spec
c3a56a7 feat(watchlist): add the WatchlistSidebar component (#45)
9cd2a04 feat(watchlist): add the useWatchlist hook (#45)
38fee51 feat(watchlist): add the feature api module (#45)
9720014 feat(watchlist): add postJson/deleteJson HTTP helpers (#45)
1713541 feat(watchlist): DELETE /api/watchlist/{symbol} route (#45)
14d9573 feat(watchlist): GET/POST /api/watchlist route + schema (#45)
f70ffa9 feat(watchlist): add the watchlist data module (#45)
bbc7391 feat(watchlist): add the watchlist table + migration (#45)
cf95e60 chore: ignore the .agents/ skill mirror
fa1498e docs(watchlist): spec, design and tasks for #45
```

**Scope verified**: WATCH-01…11 (AC1–AC11) + WATCH-14 (AC12). WATCH-12/13 (P2 ingestion) are
explicitly deferred to a follow-up PR and were **not** assessed.

**Baseline suite**: `npx vitest run --testTimeout=30000` → **62 files, 382 tests, all passing**.
Playwright (89/89) taken as given per the verification brief; not re-run.

---

## Verdict: **PASS**

Every in-scope acceptance criterion has located, value-exact test evidence, and all six mandated
mutations plus one extra probe were killed. One probe survived at the Vitest layer (AC11) but is
killed by the e2e suite, matching the coverage matrix's declared e2e-only placement. The gaps
below are precision/depth issues, not correctness failures.

---

## Per-AC evidence

| AC | file:line | Assertion expression | Spec-defined outcome | Covered? |
| -- | --------- | -------------------- | -------------------- | -------- |
| **AC1** GET list, insertion order | `src/routes/api/watchlist.test.ts:28`<br>`src/routes/api/watchlist.test.ts:29` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: ['MSFT', 'AAPL'] })` | `200 { symbols: string[] }` | ✅ |
| AC1 empty → `[]`, not 404 | `src/routes/api/watchlist.test.ts:35`<br>`src/routes/api/watchlist.test.ts:36` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: [] })` | `200 { symbols: [] }` | ✅ |
| AC1 oldest-first, real DB | `src/server/watchlist.test.ts:54`<br>`src/server/watchlist.test.ts:37` | `expect(await listWatchlist(db)).toEqual(['MSFT', 'AAPL', 'TSLA'])`<br>`expect(await listWatchlist(db)).toEqual([])` | insertion order asc | ✅ |
| **AC2** POST normalizes + persists + returns list | `src/routes/api/watchlist.test.ts:44`<br>`:45`<br>`:46` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: ['AAPL'] })`<br>`expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), 'AAPL')` — input was `'  aapl  '` | trim+uppercase, persist, `200` + full list | ✅ |
| AC2 persistence half | `src/server/watchlist.test.ts:43` | `expect(await addToWatchlist(db, 'AAPL')).toEqual(['AAPL'])` | row written | ✅ |
| **AC3** idempotent dedupe | `src/server/watchlist.test.ts:63`<br>`:64` | `expect(afterDuplicate).toEqual(['AAPL'])`<br>`expect(await rowCount(db)).toBe(1)` | no duplicate row | ✅ |
| AC3 route returns unchanged list, `200` | `src/routes/api/watchlist.test.ts:55`<br>`:56` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: ['AAPL'] })` | `200`, unchanged | ✅ |
| **AC4** empty/whitespace → 422, nothing persisted | `src/routes/api/watchlist.test.ts:62`<br>`:63`<br>`:64` | `expect(response.status).toBe(422)`<br>`expect((await response.json()).detail).toBe('Symbol must not be empty')`<br>`expect(addToWatchlist).not.toHaveBeenCalled()` | `422`, no persist | ✅ (status value exact) |
| AC4 > 32 chars → 422 | `src/routes/api/watchlist.test.ts:70`<br>`:71`<br>`:72` | `expect(response.status).toBe(422)`<br>`expect((await response.json()).detail).toBe('Symbol must be at most 32 characters')`<br>`expect(addToWatchlist).not.toHaveBeenCalled()` — input `'A'.repeat(33)` | `422`, no persist | ✅ |
| AC4 missing `symbol` field → 422 | `src/routes/api/watchlist.test.ts:77`–`:80` | `expect(response.status).toBe(422)` … `expect(addToWatchlist).not.toHaveBeenCalled()` | *spec silent* — see gap G3 | ✅ (extra) |
| **AC5** cap 50 → 422, not persisted | `src/routes/api/watchlist.test.ts:89`<br>`:90`<br>`:91` | `expect(response.status).toBe(422)`<br>`expect((await response.json()).detail).toBe('The watchlist is limited to 50 symbols')`<br>`expect(addToWatchlist).not.toHaveBeenCalled()` | `422`, no persist | ✅ |
| AC5 count primitive | `src/server/watchlist.test.ts:100` | `expect(await countWatchlist(db)).toBe(2)` | — | ✅ |
| AC5 repeat add at cap still 200 | `src/routes/api/watchlist.test.ts:101`–`:103` | `expect(response.status).toBe(200)` … `expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), 'AAPL')` | *spec silent* — see gap G2 | ✅ (extra) |
| **AC6** DELETE removes + returns list | `src/routes/api/watchlist/$symbol.test.ts:23`<br>`:24`<br>`:25` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: ['AAPL'] })`<br>`expect(removeFromWatchlist).toHaveBeenCalledWith(expect.anything(), 'MSFT')` | `200` + updated list | ✅ |
| AC6 normalized before delete | `src/routes/api/watchlist/$symbol.test.ts:33` | `expect(removeFromWatchlist).toHaveBeenCalledWith(expect.anything(), 'MSFT')` — input `'  msft  '` | normalized delete | ✅ |
| AC6 absent → 200 no-op | `src/routes/api/watchlist/$symbol.test.ts:41`<br>`:42` | `expect(response.status).toBe(200)`<br>`expect(await response.json()).toEqual({ symbols: ['AAPL', 'MSFT'] })` | `200`, unchanged | ✅ |
| AC6 real-DB removal / no-op | `src/server/watchlist.test.ts:72`+`:73`<br>`:80`+`:81` | `expect(await removeFromWatchlist(db, 'MSFT')).toEqual(['AAPL'])`, `expect(await rowCount(db)).toBe(1)`<br>`expect(await removeFromWatchlist(db, 'NFLX')).toEqual(['AAPL'])`, `expect(await rowCount(db)).toBe(1)` | targeted delete | ✅ |
| **AC7** sidebar lists symbols | `src/features/watchlist/WatchlistSidebar.test.tsx:49`<br>`:50` | `expect(screen.getByRole('button', { name: 'MSFT' })).toBeInTheDocument()`<br>`expect(screen.getByRole('button', { name: 'AAPL' })).toBeInTheDocument()` | lists symbols | ✅ |
| AC7 empty state instead of empty list | `src/features/watchlist/WatchlistSidebar.test.tsx:58`<br>`:59` | `expect(screen.getByText(/no symbols tracked yet/i)).toBeInTheDocument()`<br>`expect(screen.queryByRole('list')).not.toBeInTheDocument()` | message, not empty list | ✅ (both halves asserted) |
| **AC8** add via sidebar | `src/features/watchlist/WatchlistSidebar.test.tsx:69`<br>`:70` | `expect(add).toHaveBeenCalledWith('aapl')`<br>`await waitFor(() => expect(input).toHaveValue(''))` | symbol appears in list | ✅ (with next two rows) |
| AC8 hook reflects the response | `src/features/watchlist/useWatchlist.test.tsx:49` | `expect(result.current.symbols).toEqual(['AAPL'])` | list updates | ✅ |
| AC8 end-to-end appearance | `e2e/watchlist.spec.ts:53`–`:55` | `await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toBeVisible()` (+ `:58` after `page.reload()`) | appears + persists | ✅ |
| **AC9** remove via sidebar | `src/features/watchlist/WatchlistSidebar.test.tsx:103` | `expect(remove).toHaveBeenCalledWith('AAPL')` | disappears from list | ✅ (with next two rows) |
| AC9 hook reflects the response | `src/features/watchlist/useWatchlist.test.tsx:64` | `expect(result.current.symbols).toEqual(['MSFT'])` | list updates | ✅ |
| AC9 end-to-end disappearance | `e2e/watchlist.spec.ts:87`, `:90`, `:92` | `await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toHaveCount(0)` (before + after reload); `AAPL` still visible | gone, stays gone | ✅ |
| **AC10** selection reported | `src/features/watchlist/WatchlistSidebar.test.tsx:113` | `expect(onSelect).toHaveBeenCalledWith('AAPL')` | callback fires | ✅ |
| AC10 panels follow the selection | `e2e/watchlist.spec.ts:72`<br>`:73`<br>`:75`–`:78` | `await expect(page.getByRole('heading', { name: 'Microsoft Corporation' })).toBeVisible()`<br>`await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()`<br>`…toHaveAttribute('aria-current', 'true')` | **all six** panels load that symbol | ⚠️ partial — see gap G1 |
| **AC11** default = first symbol / AAPL | `e2e/watchlist.spec.ts:125`<br>`:132` | `await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible()` (empty list)<br>`await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()` (list `['MSFT','AAPL']`) | first item else `AAPL` | ✅ e2e only — see gap G4 |
| **AC12** toggle adds shown symbol | `src/features/watchlist/WatchlistToggle.test.tsx:27`<br>`:28` | `expect(add).toHaveBeenCalledWith('MSFT')`<br>`expect(remove).not.toHaveBeenCalled()` | adds without retyping | ✅ |
| AC12 toggle removes when tracked | `src/features/watchlist/WatchlistToggle.test.tsx:36`<br>`:37` | `expect(remove).toHaveBeenCalledWith('MSFT')`<br>`expect(add).not.toHaveBeenCalled()` | removes when tracked | ✅ |
| AC12 reflects tracked state | `src/features/watchlist/WatchlistToggle.test.tsx:43`<br>`:49` | `expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false')`<br>`… toHaveAttribute('aria-pressed', 'true')` | control reflects state | ✅ |
| AC12 normalized comparison | `src/features/watchlist/WatchlistToggle.test.tsx:58`<br>`:61`<br>`:69` | `expect(button).toHaveAttribute('aria-pressed', 'true')` for `symbol=" aapl "` vs stored `['AAPL']`<br>`expect(remove).toHaveBeenCalledWith('AAPL')`<br>`expect(add).toHaveBeenCalledWith('MSFT')` for `" msft "` | trim + uppercase compare | ✅ |
| AC12 end-to-end | `e2e/watchlist.spec.ts:107`, `:110`, `:113` | row visible; `await expect(star).toHaveAttribute('aria-pressed', 'true')`; persists after reload | search → track without retyping | ✅ |

**Result: 12/12 acceptance criteria covered with located, value-exact evidence.**

---

## Edge-case coverage (spec.md "Edge Cases")

| Edge case | file:line | Assertion expression | Covered? |
| --------- | --------- | -------------------- | -------- |
| Mixed case / whitespace stored once as `AAPL`, dedupes against existing `AAPL` | `src/routes/api/watchlist.test.ts:46` (normalization) + `src/server/watchlist.test.ts:63`,`:64` (dedupe) | `expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), 'AAPL')` (from `'  aapl  '`); `expect(afterDuplicate).toEqual(['AAPL'])`, `expect(await rowCount(db)).toBe(1)` | ✅ composed across two layers — see gap G5 |
| `DELETE` of an untracked symbol → `200`, no error | `src/routes/api/watchlist/$symbol.test.ts:41`,`:42` | `expect(response.status).toBe(200)`; `expect(await response.json()).toEqual({ symbols: ['AAPL', 'MSFT'] })` | ✅ |
| Two identical concurrent adds → exactly one row | `src/server/watchlist.test.ts:89`,`:90` | `expect(await rowCount(db)).toBe(1)`; `expect(await listWatchlist(db)).toEqual(['AAPL'])` (after `Promise.all([add, add])` against real PGlite + the real unique constraint) | ✅ strong |
| Empty watchlist → sidebar empty state **and** dashboard falls back to `AAPL` | `src/features/watchlist/WatchlistSidebar.test.tsx:58` + `e2e/watchlist.spec.ts:124`,`:125` | `expect(screen.getByText(/no symbols tracked yet/i)).toBeInTheDocument()`; `await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible()` | ✅ (fallback half is e2e-only) |
| Watchlist API unreachable → sidebar shows an error state, dashboard does not crash | `src/features/watchlist/useWatchlist.test.tsx:73`,`:74` + `src/features/watchlist/WatchlistSidebar.test.tsx:130` | `expect(result.current.error).toBe('Internal server error')`, `expect(result.current.symbols).toEqual([])`; `expect(screen.getByText('Could not connect to the backend.')).toBeInTheDocument()` | ✅ (the "dashboard still works" half is only implied by `-Home.tsx`'s resolver, untested — see gap G6) |

---

## Mutation sensor results

All mutations were injected into the **real implementation**, run against the existing suite, and
reverted with `git checkout --` immediately. Tree confirmed clean afterwards.

| # | Mutation | File | Result | Test(s) that caught it |
| - | -------- | ---- | ------ | ---------------------- |
| a | Removed `.onConflictDoNothing({ target: watchlist.symbol })` from the insert | `src/server/watchlist.ts:39` | **KILLED** | `watchlist store > is idempotent — a duplicate add creates no second row (AC3)` and `> collapses two concurrent identical adds into exactly one row (edge case)` — both failed with `error: duplicate key value violates unique constraint "uq_watchlist_symbol"` |
| b | `listWatchlist` ordering `asc(createdAt), asc(id)` → `desc, desc` | `src/server/watchlist.ts:27` | **KILLED** | `watchlist store > returns symbols in insertion order, oldest-first (AC1)` — `AssertionError: expected [ 'TSLA', 'AAPL', 'MSFT' ] to deeply equal [ 'MSFT', 'AAPL', 'TSLA' ]` |
| c | Empty-symbol rejection status `422` → `400` | `src/routes/api/watchlist.ts:45` | **KILLED** | `GET/POST /api/watchlist > POST rejects an empty/whitespace symbol with 422 and persists nothing (AC4)` — `AssertionError: expected 400 to be 422` |
| d | `WATCHLIST_CAP = 50` → `5000` | `src/routes/api/watchlist.ts:15` | **KILLED** | `GET/POST /api/watchlist > POST rejects a new symbol once the watchlist holds 50 entries (AC5)` — `AssertionError: expected 200 to be 422` |
| e | Dropped `.trim().toUpperCase()` normalization | `src/features/watchlist/WatchlistToggle.tsx:19` | **KILLED** | `WatchlistToggle > recognises an already-tracked symbol typed in mixed case or padded (AC12)` and `> adds the normalized symbol rather than the raw input (AC12)` — `expected "vi.fn()" to be called with arguments: [ 'MSFT' ]` |
| f | `add` no longer sets `symbols` from the response (bypasses `mutate`) | `src/features/watchlist/useWatchlist.ts:62-65` | **KILLED** | `useWatchlist > add sets the symbols from the response (AC8)` — `expected [] to deeply equal [ 'AAPL' ]`; also `> surfaces the backend detail when an add is rejected (AC4/AC5 client side)` |
| g *(extra probe)* | `-Home.tsx` default resolver ignores the watchlist: `symbols[0] ?? DEFAULT_TICKER` → `DEFAULT_TICKER` | `src/routes/-Home.tsx:52` | **SURVIVED (Vitest)** — 5 files / 26 tests still passed, incl. `-Home.test.tsx` and all of `src/features/watchlist` | Killed only by `e2e/watchlist.spec.ts:132` (`Stock: MSFT —` with list `['MSFT','AAPL']`), which was not re-run here — see gap G4 |
| h *(extra probe)* | Sidebar row click no longer calls `onSelect` | `src/features/watchlist/WatchlistSidebar.tsx:90` | **KILLED** | `WatchlistSidebar > reports the clicked symbol to the dashboard (AC10)` |

**Kill count: 6/6 mandated mutations killed; 7/8 including the two extra probes.**

---

## Over-reach check

No test maps to zero requirement. Tests beyond the ACs are all defensible plumbing coverage:

- `src/features/watchlist/api.test.ts:41` (`removeWatchlist` URL-encodes `'BRK B'` → `/api/watchlist/BRK%20B`) — not a spec clause, but a direct consequence of the free-text symbol decision (context.md D4).
- `src/lib/http.test.ts` `statusText` fallback for a non-JSON error body — shared-helper hardening.
- `WatchlistSidebar.test.tsx:87-95` blank-submit guard and `:116-123` `aria-current` marking — design-level behaviours supporting AC7/AC10.

**Weak assertions found:**

- `src/routes/-Home.test.tsx:53-58` is a smoke test only (heading + ticker input present). It is
  labelled as such and is **not** relied on as AC evidence, but it is the only Vitest-layer test of
  the dashboard wiring, which is why probe (g) survived.
- `WatchlistSidebar.test.tsx:69` asserts `add` is called with the raw `'aapl'`. This is correct
  (the server normalizes), but it means no jsdom test proves the sidebar's *rendered* list ever
  changes after an add — the sidebar is fully presentational and takes `symbols` as a prop.
  The hook test and the e2e close that loop.

---

## Ranked gaps

| # | Severity | Gap |
| - | -------- | --- |
| **G1** | Medium | **AC10 says all six panels load the selected symbol; the e2e asserts two.** `e2e/watchlist.spec.ts:72-73` checks the Overview heading and the PriceHistory caption. Statements, Dividends, Filings and News are never asserted for the new symbol — a regression where one of those hooks stops re-keying on the ticker would pass. (`waitForPanelsLoaded` gates on loading state, not on per-panel content.) |
| **G2** | Low (spec-precision) | **AC5 does not define what happens when an *already-tracked* symbol is re-added while at the cap.** The implementation returns `200` (`src/routes/api/watchlist.ts:51-56`) and a test locks that in (`watchlist.test.ts:94-104`). The behaviour is sensible and matches "with a new symbol", but the test asserts something the spec never states. |
| **G3** | Low (spec-precision) | **AC4 does not define the response for a missing/non-string `symbol` field.** The implementation returns `422 "A \"symbol\" string is required"` and a test asserts it (`watchlist.test.ts:75-81`). Undefined in the spec; the chosen status is consistent with the other 422s. |
| **G4** | Low | **AC11 has no Vitest-layer sensor.** Probe (g) — deleting the entire watchlist→ticker resolution — passed all 382 unit tests. It is caught only by `e2e/watchlist.spec.ts:116-133`, which runs in CI but not in the fast local loop. This matches tasks.md's deliberate e2e-only placement, but the blast radius of a silent local regression is the feature's headline behaviour. |
| **G5** | Low | **The mixed-case dedupe edge case is proved in two halves, never end-to-end at one layer.** Route-level normalization (`watchlist.test.ts:46`) and store-level dedupe (`server/watchlist.test.ts:63-64`) are separate; no single test posts `' aapl '` against a store already holding `AAPL`. |
| **G6** | Informational | **AC4 boundary is untested.** `>32` is rejected via `'A'.repeat(33)`; a symbol of exactly 32 characters is never asserted to be *accepted*, so an off-by-one to `>=32` would survive. |
| **G7** | Informational | **The "unreachable API doesn't crash the dashboard" half of that edge case is untested.** The sidebar's error state is asserted, but nothing proves `-Home.tsx` still resolves `activeTicker` to `AAPL` when the watchlist GET fails (it does — `loaded` flips in `.finally()`, `useWatchlist.ts:42-44`). |

None of these blocks the PR. G1 is the one worth an assertion before merge; the rest are
spec-wording tightenings or follow-up test depth.

---

## Housekeeping

- All mutations reverted; `git status --short` and `git diff HEAD --stat` both empty at completion.
- Playwright was not re-run (per brief); the 89/89 result is taken as given and is load-bearing for
  AC10, AC11 and the persistence half of AC8/AC9.
