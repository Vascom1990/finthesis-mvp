# Company News (P1) Design

**Spec**: `.specs/features/company-news/spec.md` (P1 only — the default cached feed)
**Status**: Draft
**Conforms to**: AD-001…AD-008 (`.specs/STATE.md`). No decisions superseded.

---

## Architecture Overview

P1 is a straight application of the existing stacked-panel pattern (Overview / Dividends /
Filings): a best-effort provider client → a cache-aside endpoint → a feature-owned frontend panel.
News is **not** US/CIK-gated (unlike EDGAR), so it does **not** reuse `_edgar_cached`; it gets a
small dedicated cache-aside flow reusing the same primitives (`_cache_is_fresh`, `_rehydrate`,
`store`).

```mermaid
graph TD
    A[News panel] -->|getNews symbol| B[GET /api/news/:symbol]
    B --> C{fresh cache?}
    C -->|yes| D[rehydrate + return]
    C -->|no| E[finnhub.fetch_company_news]
    E -->|articles| F[normalize, cap 20, cache, return]
    E -->|None failure| G{stale cache?}
    G -->|yes| D
    G -->|no| H[200 news: empty]
```

---

## Code Reuse Analysis

### Existing components to leverage

| Component | Location | How to use |
| --------- | -------- | ---------- |
| Provider contract (best-effort, `requests`, `settings`, `NamedTuple`, logger) | `backend/providers/sec_edgar.py` | Mirror for `finnhub.py` |
| `settings.finnhub_api_key` | `backend/config.py:32` | Read key (already wired by #29); no `.env.example` change |
| `store.read_payload` / `write_payload` | `backend/store.py` | Cache-aside for `payload_type="news"` |
| `_cache_is_fresh`, `_rehydrate` | `backend/main.py:328,339` | Reuse in the news cache-aside flow |
| Pydantic response models | `backend/main.py:143,180` | Mirror `DividendsResponse`/`FilingsResponse` shape |
| `useResource` hook | `frontend/src/hooks/useResource.ts` | Drives `useNews` (single-key: symbol) |
| `Panel` + shadcn primitives | `frontend/src/components/` | Panel framing + loading/error states |
| `toErrorMessage`, `API_URL` | `frontend/src/lib/http.ts` | api.ts + error mapping |
| Dividends feature trio | `frontend/src/features/dividends/` | Template for the news feature folder |

### Integration points

| System | Integration |
| ------ | ----------- |
| FastAPI app | New `@app.get("/api/news/{symbol}")` in `main.py`, `db: DbDep` for cache |
| Cache store | One `cached_payloads` row per symbol at `payload_type="news"` |
| React App | `useNews(ticker)` + `<News/>` added to the panel stack in `App.tsx` |

---

## Components

### `finnhub` provider client
- **Purpose**: Fetch + normalize a symbol's recent company news from Finnhub (best-effort).
- **Location**: `backend/providers/finnhub_client.py`
- **Interfaces**:
  - `fetch_company_news(symbol: str, *, days: int = 30) -> list[NewsArticle] | None`
    — GETs `https://finnhub.io/api/v1/company-news?symbol=&from=&to=&token=`; `from = today-days`,
    `to = today`. Returns normalized articles (deduped by url, newest-first) on success (possibly
    empty), or `None` on any failure or missing key (best-effort, never raises).
  - `NewsArticle(NamedTuple)`: `headline: str`, `source: str`, `url: str`, `published: datetime` (aware UTC).
- **Normalization rules**: map Finnhub `headline`/`source`/`url`/`datetime`(unix s → aware UTC);
  **skip** items missing headline, url, or a valid timestamp; **de-dupe** by url keeping newest;
  sort newest-first. `None`/missing key → log + return `None`.
- **Dependencies**: `requests`, `settings.finnhub_api_key`, `logging`.
- **Reuses**: sec_edgar's structure (timeout const, best-effort try/except, module logger).

### `get_news` endpoint + `NewsItem`/`NewsResponse`
- **Purpose**: Serve the cached, capped, normalized default news feed.
- **Location**: `backend/main.py`
- **Interfaces**: `get_news(symbol: str, db: DbDep) -> NewsResponse`
  - Cache-aside: fresh (`< NEWS_TTL = 30 min`) cache → rehydrate + return.
  - Miss → `finnhub.fetch_company_news(sym, days=30)`. `None` → stale cache if present, else
    `NewsResponse(symbol, news=[])`. Articles → build items, **cap `[:20]`**, cache the response, return.
  - Always 200 (AD-005); never 500 (AD-006).
- **Models**:
  - `NewsItem`: `headline: str`, `source: str`, `url: str`, `datetime: str` (ISO 8601 UTC).
  - `NewsResponse`: `symbol: str`, `news: list[NewsItem]` (newest-first; empty normal).
- **Reuses**: `_cache_is_fresh`, `_rehydrate`, `store`, `normalize_ticker`.

### `formatRelativeTime` util
- **Purpose**: Turn an ISO datetime into `just now` / `Nm ago` / `Nh ago` / `Nd ago` / absolute date.
- **Location**: `frontend/src/features/news/relativeTime.ts`
- **Interface**: `formatRelativeTime(iso: string, now?: Date): string` (injectable `now` for tests).
  Invalid/unparseable input → returns the raw string (degrade, never "NaN").
- **Reuses**: none (pure function).

### News feature (frontend)
- **Location**: `frontend/src/features/news/`
- `api.ts`: `NewsItem`, `NewsResponse` interfaces (mirror backend); `getNews(symbol): Promise<NewsResponse>`.
- `useNews.ts`: `useNews(symbol)` → `useResource(getNews, symbol)` → `{ news, loading, error }`.
- `News.tsx`: presentational panel — headline (link, new tab, `rel="noopener noreferrer"`), source,
  relative time; `loading`/`error`/empty ("No recent news for this symbol.") states; scrollable list.
- **App wiring**: `App.tsx` adds `useNews(ticker)` and `<News .../>` in the stack.

---

## Data Models

```typescript
// frontend/src/features/news/api.ts — mirrors backend main.NewsItem / NewsResponse
export interface NewsItem { headline: string; source: string; url: string; datetime: string; }
export interface NewsResponse { symbol: string; news: NewsItem[]; } // newest-first; empty normal
```

---

## Error Handling Strategy

| Scenario | Handling | User impact |
| -------- | -------- | ----------- |
| Missing `FINNHUB_API_KEY` | Provider logs + returns `None` → endpoint 200 empty | "No recent news for this symbol." |
| Provider HTTP/timeout/parse error | Best-effort `None` → stale cache or 200 empty | Stale news, or empty panel; never an error toast |
| Malformed article (no headline/url/ts) | Skipped in normalization | Fewer rows; panel still renders |
| Quiet/unknown/non-US symbol | Provider returns `[]` → 200 empty (cached) | Empty message |
| Frontend malformed `datetime` | `formatRelativeTime` returns raw string | Shows raw value, no crash |
| Network down (frontend) | `useResource` → `toErrorMessage` | Error state in panel |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| Provider `None` (failure) vs `[]` (success-empty) must be distinct or a transient outage overwrites good cache with empty | `finnhub.py` / `get_news` | Losing cached news on a blip | Contract: failure → `None` (never cached); only a successful fetch (incl. genuine `[]`) is cached |
| `datetime` is a Python builtin; using it as a Pydantic field name shadows nothing at runtime but reads oddly | `main.NewsItem` | Readability | Field name `datetime` matches the spec's API contract; scoped to the model, acceptable |
| No test currently exercises a keyless provider path | new | Silent 500 risk if mishandled | Provider unit test asserts missing-key → `None`; endpoint test asserts 200 empty |

---

## Tech Decisions (non-obvious)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Cache-aside helper | Dedicated news flow, not `_edgar_cached` | News isn't CIK/US-gated; reuses `_cache_is_fresh`/`_rehydrate`/`store` without EDGAR's 404 semantics |
| What gets cached | The capped 20-item response | P1 has no server-side filtering (unlike filings); custom P2 queries are uncached, so the full block isn't needed |
| Provider failure signal | `None` = failure, `[]` = success-empty | Prevents a transient outage from caching an empty feed over good data |
| Relative time location | `features/news/` (not `lib/`) | Feature-owned per CLAUDE.md; promote to `lib/` only if a second feature needs it |

> No new project-level (AD) decisions — P1 conforms to the existing AD-001…AD-008.
