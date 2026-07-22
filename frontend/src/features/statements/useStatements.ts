import { getStatements } from './api';
import { useResource } from '@/hooks/useResource';

// Fetches financial statements for `symbol`, refetching when it changes. The
// unsupported-symbol 404 message surfaces through useResource's toErrorMessage handling.
export function useStatements(symbol: string) {
  const { data, loading, error } = useResource(getStatements, symbol);
  return { statements: data, loading, error };
}
