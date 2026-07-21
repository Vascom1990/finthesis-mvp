import { getOverview } from '@/lib/api';
import { useResource } from '@/hooks/useResource';

// Fetches the quote + profile overview for `symbol`, refetching when it changes.
// Returns { overview, loading, error }.
export function useOverview(symbol: string) {
  const { data, loading, error } = useResource(getOverview, symbol);
  return { overview: data, loading, error };
}
