import { getFilings } from './api';
import { useResource } from '@/hooks/useResource';

// useResource keys on a single string, so encode (symbol, forms) into one key and decode
// it in this module-level fetcher (kept a stable reference, as useResource expects).
function fetchFilingsByKey(key: string) {
  const [symbol, forms] = key.split('\n');
  return getFilings(symbol, forms || undefined);
}

// Fetches a symbol's recent SEC filings, refetching when the symbol or the `forms` filter
// changes. The unsupported-symbol 404 message surfaces through useResource's
// toErrorMessage handling.
export function useFilings(symbol: string, forms = '') {
  const { data, loading, error } = useResource(fetchFilingsByKey, `${symbol}\n${forms}`);
  return { filings: data, loading, error };
}
