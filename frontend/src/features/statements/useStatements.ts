import { getStatements } from '@/lib/api';
import { useResource } from '@/hooks/useResource';

// Fetches financial statements for `symbol`, refetching when it changes.
// Returns { statements, loading, error }. The unsupported-symbol 404 message
// surfaces through the shared hook's toErrorMessage handling.
export function useStatements(symbol: string) {
  const { data, loading, error } = useResource(getStatements, symbol);
  return { statements: data, loading, error };
}
