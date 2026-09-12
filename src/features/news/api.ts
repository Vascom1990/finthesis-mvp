import { getJson } from '@/lib/http'

/** A single company-news item. Mirrors `main.NewsItem` in the backend. */
export interface NewsItem {
  /** article title */
  headline: string
  /** publisher, e.g. "Reuters" */
  source: string
  /** link to the original article */
  url: string
  /** publication time, ISO 8601 UTC (e.g. "2024-08-02T12:00:00Z") */
  datetime: string
}

/** Mirrors `main.NewsResponse`. `news` is newest-first; an empty list is a normal state. */
export interface NewsResponse {
  symbol: string
  news: NewsItem[]
  /**
   * True when the provider call behind this response failed (90-2) — distinct from a
   * genuine empty result, so the panel can show "temporarily unavailable" rather than
   * falsely claiming there's no news for the symbol. The backend always sends this field;
   * optional here only so fixtures/tests built before 90-2 (implicitly "available") don't
   * all need updating to add it.
   */
  unavailable?: boolean
  /**
   * The `from`/`to` actually used, after server-side clamping (90-3) — present only for a
   * custom (date-range) query whose requested range fell outside the supported window.
   */
  effectiveFrom?: string
  effectiveTo?: string
}

/**
 * A custom browsing query (#79). Every field is optional and `{}` means "the default
 * cached feed" — sending no params at all is what keeps a request on the server's cached
 * path, so an empty query must produce an empty query string.
 */
export interface NewsQuery {
  /** inclusive window start, `YYYY-MM-DD` */
  from?: string
  /** inclusive window end, `YYYY-MM-DD` */
  to?: string
  /** upper bound on items returned; the server soft-caps it at 200 */
  count?: number
}

/**
 * Fetches a symbol's company news, newest-first. A quiet or unknown symbol resolves to an
 * empty `news` array — a normal, non-error result (the backend never 404s here).
 *
 * Without `query` this hits the server's cached default feed. With any field set it
 * becomes a custom query, which the server fetches live and does not cache — so callers
 * should send one only in response to a deliberate user action, not on every keystroke.
 */
export async function getNews(symbol: string, query?: NewsQuery): Promise<NewsResponse> {
  return getJson<NewsResponse>(`/api/news/${symbol}`, {
    params: {
      from: query?.from,
      to: query?.to,
      count: query?.count?.toString(),
    },
  })
}
