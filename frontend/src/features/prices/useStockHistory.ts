import { useEffect, useState } from 'react';
import { getHistory, type HistoryPoint, type Period } from './api';
import { NoDataError, toErrorMessage } from '@/lib/http';

interface Request {
  ticker: string;
  period: Period;
  /** Bumped by load() so re-requesting the same ticker (e.g. to retry) still refetches. */
  nonce: number;
}

interface Result {
  key: string | null;
  history: HistoryPoint[] | null;
  error: string | null;
}

const keyOf = ({ ticker, period, nonce }: Request) => `${ticker}|${period}|${nonce}`;

/**
 * Owns the price-history request lifecycle for a ticker + selected period.
 * Returns { ticker, period, history, loading, error } plus load(nextTicker) and
 * selectPeriod(nextPeriod) actions.
 *
 * `loading` is *derived* — true until the latest result matches the request in flight —
 * which is the same rule `useResource` follows; see the note there. This hook can't just
 * call useResource because it also exposes imperative actions and keys off two values
 * plus a retry nonce, but it deliberately mirrors the pattern: deriving means the effect
 * never calls setState synchronously, which is what keeps it clean under
 * react-hooks/set-state-in-effect.
 */
export function useStockHistory(defaultPeriod: Period, defaultTicker: string) {
  const [request, setRequest] = useState<Request>({
    ticker: defaultTicker,
    period: defaultPeriod,
    nonce: 0,
  });
  const [result, setResult] = useState<Result>({ key: null, history: null, error: null });

  const { ticker, period } = request;
  const key = keyOf(request);

  useEffect(() => {
    let cancelled = false;

    getHistory(ticker, period)
      .then(points => {
        if (!cancelled) setResult({ key, history: points, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (!(err instanceof NoDataError)) console.error('Error fetching history:', err);
        setResult({ key, history: null, error: toErrorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, period, key]);

  const loading = result.key !== key;

  function load(nextTicker: string) {
    setRequest(current => ({ ...current, ticker: nextTicker, nonce: current.nonce + 1 }));
  }

  function selectPeriod(nextPeriod: Period) {
    setRequest(current =>
      current.period === nextPeriod ? current : { ...current, period: nextPeriod },
    );
  }

  return {
    ticker,
    period,
    // Hide the previous request's data while a new one is in flight, so the panel never
    // shows one ticker's series under another ticker's label.
    history: loading ? null : result.history,
    error: loading ? null : result.error,
    loading,
    load,
    selectPeriod,
  };
}
