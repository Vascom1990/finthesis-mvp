import { getOverview } from './api';
import { useResource } from './useResource';

// Fetches the quote + profile overview for `symbol`, refetching when it changes.
// Returns { overview, loading, error }.
export function useOverview(symbol) {
  const { data, loading, error } = useResource(getOverview, symbol);
  return { overview: data, loading, error };
}
