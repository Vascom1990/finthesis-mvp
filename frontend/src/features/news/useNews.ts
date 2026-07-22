import { getNews } from './api';
import { useResource } from '@/hooks/useResource';

// Fetches a symbol's recent company news, refetching when the symbol changes. A quiet or
// unknown symbol resolves to an empty list — a normal, non-error state. Any backend/network
// error surfaces through useResource's toErrorMessage handling.
export function useNews(symbol: string) {
  const { data, loading, error } = useResource(getNews, symbol);
  return { news: data, loading, error };
}
