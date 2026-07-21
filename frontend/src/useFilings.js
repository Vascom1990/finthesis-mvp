import { getFilings } from './api';
import { useResource } from './useResource';

// useResource keys on a single value, so encode (symbol, forms) into one string and
// decode it in this module-level fetcher (kept stable, as useResource expects).
function fetchFilingsByKey(key) {
  const [symbol, forms] = key.split('\n');
  return getFilings(symbol, forms || undefined);
}

// Fetches a symbol's recent SEC filings, refetching when the symbol or the `forms`
// filter changes. Returns { filings, loading, error }. The unsupported-symbol 404
// message surfaces through the shared hook's toErrorMessage handling.
export function useFilings(symbol, forms = '') {
  const { data, loading, error } = useResource(fetchFilingsByKey, `${symbol}\n${forms}`);
  return { filings: data, loading, error };
}
