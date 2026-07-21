import { useEffect, useState } from 'react';
import { searchSymbols } from '@/lib/api';
import type { SymbolSuggestion } from '@/lib/types';

const DEBOUNCE_MS = 250;

// Debounced symbol search for the given query text.
// Returns { suggestions, loading }; a blank query yields an empty list.
export function useSymbolSearch(query: string) {
  const [suggestions, setSuggestions] = useState<SymbolSuggestion[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    // All state updates happen inside the debounce callback (never synchronously
    // in the effect body), so a rapid keystroke only cancels a pending timer.
    const timer = setTimeout(() => {
      if (!query.trim()) {
        setSuggestions([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      searchSymbols(query, { signal: controller.signal })
        .then(results => setSuggestions(results))
        .catch((err: unknown) => {
          // Ignore aborts from superseded keystrokes; drop suggestions on real errors.
          const name = err instanceof Error ? err.name : '';
          if (name !== 'CanceledError' && name !== 'AbortError') {
            setSuggestions([]);
          }
        })
        .finally(() => setLoading(false));
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return { suggestions, loading };
}
