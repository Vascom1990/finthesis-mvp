import { getDividends } from './api';
import { useResource } from '@/hooks/useResource';

// Fetches the dividend history for `symbol`, refetching when it changes. A company that
// pays no dividends resolves to an empty `dividends` array — a normal, non-error state.
export function useDividends(symbol: string) {
  const { data, loading, error } = useResource(getDividends, symbol);
  return { dividends: data, loading, error };
}
