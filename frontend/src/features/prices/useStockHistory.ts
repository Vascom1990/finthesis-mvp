import { useEffect, useState } from 'react';
import { getHistory, NoDataError, toErrorMessage } from '@/lib/api';
import type { HistoryPoint, Period } from '@/lib/types';

// Owns the price-history request lifecycle for a ticker + selected period.
// Returns { ticker, period, history, loading, error } plus load(nextTicker) and
// selectPeriod(nextPeriod) actions.
export function useStockHistory(defaultPeriod: Period, defaultTicker: string) {
  const [ticker, setTicker] = useState(defaultTicker);
  const [period, setPeriod] = useState<Period>(defaultPeriod);
  // Bumped on every load() so re-requesting the same ticker (e.g. to retry) still refetches.
  const [reloadNonce, setReloadNonce] = useState(0);
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    getHistory(ticker, period)
      .then(points => {
        if (!cancelled) setHistory(points);
      })
      .catch((err: unknown) => {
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
  }, [ticker, period, reloadNonce]);

  // Reset request state in the actions (not the effect) so the effect stays a pure fetch.
  function beginRequest() {
    setError(null);
    setLoading(true);
  }

  function load(nextTicker: string) {
    beginRequest();
    setTicker(nextTicker);
    setReloadNonce(nonce => nonce + 1);
  }

  function selectPeriod(nextPeriod: Period) {
    if (nextPeriod === period) return;
    beginRequest();
    setPeriod(nextPeriod);
  }

  return { ticker, period, history, loading, error, load, selectPeriod };
}
