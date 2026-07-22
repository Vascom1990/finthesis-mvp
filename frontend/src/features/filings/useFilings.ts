import { getFilings } from './api';
import { useResource } from '@/hooks/useResource';

// Fetches a symbol's recent SEC filings, refetching when it changes. The
// unsupported-symbol 404 message surfaces through useResource's toErrorMessage handling.
export function useFilings(symbol: string) {
  const { data, loading, error } = useResource(getFilings, symbol);
  return { filings: data, loading, error };
}
