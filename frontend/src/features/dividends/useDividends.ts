import { getDividends } from '@/lib/api';
import { useResource } from '@/hooks/useResource';

// Fetches the dividend history for `symbol`, refetching when it changes.
// Returns { dividends, loading, error }. A company that pays no dividends resolves to
// an object with an empty `dividends` array (a normal, non-error state).
export function useDividends(symbol: string) {
  const { data, loading, error } = useResource(getDividends, symbol);
  return { dividends: data, loading, error };
}
