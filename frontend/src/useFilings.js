import { getFilings } from './api';
import { useResource } from './useResource';

// Fetches a symbol's recent SEC filings, refetching when it changes.
// Returns { filings, loading, error }. The unsupported-symbol 404 message surfaces
// through the shared hook's toErrorMessage handling.
export function useFilings(symbol) {
  const { data, loading, error } = useResource(getFilings, symbol);
  return { filings: data, loading, error };
}
