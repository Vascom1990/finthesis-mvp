import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getFilingSentiment } from './api';

// Score this many of the most recent narrative filings automatically on load; the rest
// are scored on demand via scoreAll().
const AUTO_COUNT = 5;
// Cap concurrent sentiment requests so "Score all" stays gentle on the SEC.
const MAX_CONCURRENCY = 3;

// Forms whose primary document is narrative prose worth scoring. Ownership forms (3/4/5),
// schedules and XBRL exhibits have little text, so we neither badge nor score them.
const NARRATIVE_PREFIXES = ['10-K', '10-Q', '8-K', '20-F', '40-F', 'S-1', 'S-4', 'DEF 14A', '424B'];

export function isNarrative(form) {
  return typeof form === 'string' && NARRATIVE_PREFIXES.some(p => form.startsWith(p));
}

// sentiments map: accession -> { status: 'loading' | 'done' | 'error', data? }
function reducer(state, action) {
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
async function runPool(tasks, limit) {
  const queue = [...tasks];
  const worker = async () => {
    while (queue.length) {
      await queue.shift()();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

// Manages per-filing sentiment for `symbol`'s `filings`: auto-scores the most recent few,
// exposes scoreAll() to score the rest in the background (non-blocking, throttled), and
// returns a map the UI reads to show each filing's badge. Results from a previous symbol
// are ignored once the symbol changes (guarded by a run id).
export function useFilingSentiments(symbol, filings) {
  const [sentiments, dispatch] = useReducer(reducer, {});
  const [scoringAll, setScoringAll] = useState(false);
  const runIdRef = useRef(0);
  const inFlightRef = useRef(new Set());

  const items = useMemo(
    () => (Array.isArray(filings?.filings) ? filings.filings : []),
    [filings],
  );

  const scoreOne = useCallback(
    (runId, accession) => {
      // Bail entirely for a superseded run (symbol changed): don't touch the current
      // symbol's in-flight set, don't dispatch, don't fetch. This makes scoreAll()'s pool
      // cancel-safe — leftover tasks from the old symbol drain as no-ops.
      if (runIdRef.current !== runId) return Promise.resolve();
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
    Promise.resolve().then(() => {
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
        .forEach(f => scoreOne(runId, f.accession));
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
    runPool(
      remaining.map(f => () => scoreOne(runId, f.accession)),
      MAX_CONCURRENCY,
    ).finally(() => {
      if (runIdRef.current === runId) setScoringAll(false);
    });
  }, [items, scoreOne]);

  // Narrative filings still worth scoring (never scored, or a retryable error).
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
