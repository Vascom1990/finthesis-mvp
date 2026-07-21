import { useEffect, useState } from 'react';
import { toErrorMessage } from './api';

// Generic fetch hook: calls `fetcher(key)` and refetches when `key` changes.
// Returns { data, loading, error }.
//
// `loading` is *derived* (true until the latest result matches the requested key), so
// the effect never calls setState synchronously — it only reports the outcome in the
// async callbacks, keeping it clean under react-hooks/set-state-in-effect. `fetcher`
// should be a stable reference (e.g. a module-level API function).
export function useResource(fetcher, key) {
  const [result, setResult] = useState({ key: null, data: null, error: null });

  useEffect(() => {
    let cancelled = false;

    fetcher(key)
      .then(data => {
        if (!cancelled) setResult({ key, data, error: null });
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error fetching resource:', err);
        setResult({ key, data: null, error: toErrorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [fetcher, key]);

  const loading = result.key !== key;
  return {
    data: loading ? null : result.data,
    error: loading ? null : result.error,
    loading,
  };
}
