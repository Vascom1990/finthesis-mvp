import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getFilingSentiment } from './api';
import type { FilingSentiment, FilingsResponse } from './api';

// Score this many of the most recent narrative filings automatically on load; the rest
// are scored on demand via scoreAll().
const AUTO_COUNT = 5;
// Cap concurrent sentiment requests so "Score all" stays gentle on the SEC.
const MAX_CONCURRENCY = 3;

// Forms whose primary document is narrative prose worth scoring. Ownership forms (3/4/5),
// schedules and XBRL exhibits have little text, so we neither badge nor score them.
const NARRATIVE_PREFIXES = ['10-K', '10-Q', '8-K', '20-F', '40-F', 'S-1', 'S-4', 'DEF 14A', '424B'];

export function isNarrative(form: string | undefined | null): boolean {
  return typeof form === 'string' && NARRATIVE_PREFIXES.some(p => form.startsWith(p));
}

/** One filing's scoring state; `data` is only present once `status` is 'done'. */
export type SentimentEntry =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'done'; data: FilingSentiment };

/** accession -> that filing's scoring state. */
export type SentimentMap = Record<string, SentimentEntry | undefined>;

type Action =
  | { type: 'reset' }
  | { type: 'set'; accession: string; entry: SentimentEntry };

function reducer(state: SentimentMap, action: Action): SentimentMap {
  switch (action.type) {
    case 'reset':
      return {};
    case 'set':
      return { ...state, [action.accession]: action.entry };
    default:
      return state;
  }
}

// Runs thunk `tasks` with at most `limit` in flight at once (a tiny worker pool).
async function runPool(tasks: (() => Promise<void>)[], limit: number): Promise<void> {
  const queue = [...tasks];
  const worker = async () => {
    while (queue.length) {
      await queue.shift()!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

export interface FilingSentiments {
  sentiments: SentimentMap;
  scoreAll: () => void;
  scoringAll: boolean;
  /** Narrative filings still worth scoring (never scored, or a retryable error). */
  remaining: number;
}

// Manages per-filing sentiment for `symbol`'s `filings`: auto-scores the most recent few,
// exposes scoreAll() to score the rest in the background (non-blocking, throttled), and
// returns a map the UI reads to show each filing's badge. Results from a previous symbol
// are ignored once the symbol changes (guarded by a run id).
export function useFilingSentiments(
  symbol: string | undefined,
  filings: FilingsResponse | null | undefined,
): FilingSentiments {
  const [sentiments, dispatch] = useReducer(reducer, {});
  const [scoringAll, setScoringAll] = useState(false);
  const runIdRef = useRef(0);
  const inFlightRef = useRef<Set<string>>(new Set());

  const items = useMemo(() => filings?.filings ?? [], [filings]);

  const scoreOne = useCallback(
    (runId: number, accession: string): Promise<void> => {
      // Bail entirely for a superseded run (symbol changed): don't touch the current
      // symbol's in-flight set, don't dispatch, don't fetch. This makes scoreAll()'s pool
      // cancel-safe — leftover tasks from the old symbol drain as no-ops.
      if (runIdRef.current !== runId) return Promise.resolve();
      // No symbol yet (filings still loading): nothing to score against.
      if (!symbol) return Promise.resolve();
      if (inFlightRef.current.has(accession)) return Promise.resolve();
      inFlightRef.current.add(accession);
      dispatch({ type: 'set', accession, entry: { status: 'loading' } });
      return getFilingSentiment(symbol, accession).then(
        data => {
          if (runIdRef.current === runId) {
            dispatch({ type: 'set', accession, entry: { status: 'done', data } });
          }
        },
        () => {
          if (runIdRef.current !== runId) return;
          // Drop from in-flight so a later scoreAll() can retry a failed one.
          inFlightRef.current.delete(accession);
          dispatch({ type: 'set', accession, entry: { status: 'error' } });
        },
      );
    },
    [symbol],
  );

  // On symbol/filings change: discard prior results and auto-score the recent few.
  useEffect(() => {
    runIdRef.current += 1;
    const runId = runIdRef.current;
    inFlightRef.current = new Set();
    let cancelled = false;

    // Defer state changes out of the synchronous effect body so this stays clean under
    // react-hooks/set-state-in-effect (same approach as useResource: only touch state in
    // async callbacks). Reset for the new symbol, then auto-score its recent narrative filings.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      dispatch({ type: 'reset' });
      setScoringAll(false);
      if (!symbol) return;
      items
        .filter(f => isNarrative(f.form))
        // Auto-score the most recent few regardless of backend order (filed_date is an
        // ISO date, so a descending string sort is newest-first). .filter() already made
        // a copy, so sorting here doesn't mutate the filings prop.
        .sort((a, b) => (a.filed_date < b.filed_date ? 1 : a.filed_date > b.filed_date ? -1 : 0))
        .slice(0, AUTO_COUNT)
        .forEach(f => void scoreOne(runId, f.accession));
    });

    return () => {
      cancelled = true;
    };
  }, [symbol, items, scoreOne]);

  const scoreAll = useCallback(() => {
    const runId = runIdRef.current;
    const remaining = items.filter(
      f => isNarrative(f.form) && !inFlightRef.current.has(f.accession),
    );
    if (!remaining.length) return;
    setScoringAll(true);
    void runPool(
      remaining.map(f => () => scoreOne(runId, f.accession)),
      MAX_CONCURRENCY,
    ).finally(() => {
      if (runIdRef.current === runId) setScoringAll(false);
    });
  }, [items, scoreOne]);

  const remaining = useMemo(
    () =>
      items.filter(f => {
        if (!isNarrative(f.form)) return false;
        const entry = sentiments[f.accession];
        return !entry || entry.status === 'error';
      }).length,
    [items, sentiments],
  );

  return { sentiments, scoreAll, scoringAll, remaining };
}
