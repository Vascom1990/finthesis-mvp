import { getNews, type NewsQuery } from './api'
import { useResource } from '@/hooks/useResource'

// useResource keys on a single string, so encode (symbol, from, to, count) into one key
// and decode it in this module-level fetcher (kept a stable reference, as useResource
// expects). Same approach as useFilings' (symbol, forms) key — a newline separator is safe
// because none of the four fields can contain one.
const SEPARATOR = '\n'

function fetchNewsByKey(key: string) {
  const [symbol, from, to, count] = key.split(SEPARATOR)
  return getNews(symbol, {
    from: from || undefined,
    to: to || undefined,
    count: count ? Number(count) : undefined,
  })
}

// Fetches a symbol's company news, refetching when the symbol or any part of the browsing
// query changes. An omitted/empty query means the cached default feed. A quiet or unknown
// symbol resolves to an empty list — a normal, non-error state. Any backend/network error
// surfaces through useResource's toErrorMessage handling.
export function useNews(symbol: string, query?: NewsQuery) {
  const key = [symbol, query?.from ?? '', query?.to ?? '', query?.count ?? ''].join(SEPARATOR)
  const { data, loading, error } = useResource(fetchNewsByKey, key)
  return { news: data, loading, error }
}
