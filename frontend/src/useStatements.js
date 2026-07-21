import { useEffect, useState } from 'react';
import { getStatements, toErrorMessage } from './api';

// Fetches financial statements for `symbol`, refetching when it changes.
// Returns { statements, loading, error }.
//
// Mirrors useOverview: `loading` is *derived* (true until the latest result matches the
// requested symbol), so the effect never calls setState synchronously — it only reports
// the outcome in the async callbacks, keeping it clean under react-hooks lint rules.
export function useStatements(symbol) {
  const [result, setResult] = useState({ symbol: null, statements: null, error: null });

  useEffect(() => {
    let cancelled = false;

    getStatements(symbol)
      .then(statements => {
        if (!cancelled) setResult({ symbol, statements, error: null });
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error fetching statements:', err);
        setResult({ symbol, statements: null, error: toErrorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const loading = result.symbol !== symbol;
  return {
    statements: loading ? null : result.statements,
    error: loading ? null : result.error,
    loading,
  };
}
