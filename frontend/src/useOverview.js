import { useEffect, useState } from 'react';
import { getOverview, toErrorMessage } from './api';

// Fetches the quote + profile overview for `symbol`, refetching when it changes.
// Returns { overview, loading, error }.
//
// `loading` is *derived* (true until the latest result matches the requested symbol),
// so the effect never calls setState synchronously — it only reports the outcome in
// the async callbacks. That keeps it clean under react-hooks/set-state-in-effect.
export function useOverview(symbol) {
  const [result, setResult] = useState({ symbol: null, overview: null, error: null });

  useEffect(() => {
    let cancelled = false;

    getOverview(symbol)
      .then(overview => {
        if (!cancelled) setResult({ symbol, overview, error: null });
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error fetching overview:', err);
        setResult({ symbol, overview: null, error: toErrorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const loading = result.symbol !== symbol;
  return {
    overview: loading ? null : result.overview,
    error: loading ? null : result.error,
    loading,
  };
}
