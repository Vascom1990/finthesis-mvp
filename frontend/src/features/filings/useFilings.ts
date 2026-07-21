import { getFilings } from '@/lib/api';
import { useResource } from '@/hooks/useResource';

// Fetches a symbol's recent SEC filings, refetching when it changes.
// Returns { filings, loading, error }. The unsupported-symbol 404 message surfaces
// through the shared hook's toErrorMessage handling.
export function useFilings(symbol: string) {
  const { data, loading, error } = useResource(getFilings, symbol);
  return { filings: data, loading, error };
}
