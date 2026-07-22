import { getOverview } from './api';
import { useResource } from '@/hooks/useResource';

// The feature's public entry point: fetches the quote + profile overview for `symbol`,
// refetching when it changes. Thin over useResource by design — it names the feature's
// data so callers don't reach past it, and gives the feature one place to grow.
export function useOverview(symbol: string) {
  const { data, loading, error } = useResource(getOverview, symbol);
  return { overview: data, loading, error };
}
