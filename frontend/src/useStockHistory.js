import { useEffect, useState } from 'react';
import { getHistory, NoDataError, toErrorMessage } from './api';

// Owns the price-history request lifecycle for a single ticker.
// Returns the current { ticker, history, loading, error } plus a load(nextTicker) action.
export function useStockHistory(period, defaultTicker) {
  const [ticker, setTicker] = useState(defaultTicker);
  // Bumped on every load() so re-requesting the same ticker (e.g. to retry) still refetches.
  const [reloadNonce, setReloadNonce] = useState(0);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    getHistory(ticker, period)
      .then(points => {
        if (!cancelled) setHistory(points);
      })
      .catch(err => {
        if (cancelled) return;
        if (!(err instanceof NoDataError)) console.error('Error fetching history:', err);
        setHistory(null);
        setError(toErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, reloadNonce, period]);

  // Reset request state in the action (not the effect) so the effect stays a pure fetch.
  function load(nextTicker) {
    setError(null);
    setLoading(true);
    setTicker(nextTicker);
    setReloadNonce(nonce => nonce + 1);
  }

  return { ticker, history, loading, error, load };
}
