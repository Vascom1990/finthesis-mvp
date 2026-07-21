import { getDividends } from './api';
import { useResource } from './useResource';

// Fetches the dividend history for `symbol`, refetching when it changes.
// Returns { dividends, loading, error }. A company that pays no dividends resolves to
// an object with an empty `dividends` array (a normal, non-error state).
export function useDividends(symbol) {
  const { data, loading, error } = useResource(getDividends, symbol);
  return { dividends: data, loading, error };
}
