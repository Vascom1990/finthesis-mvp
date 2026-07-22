import { lazy, Suspense, useMemo } from 'react';
import { Panel } from '@/components/Panel';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { DividendsResponse } from './api';

// Most recent events shown in the mini bar chart; the full history stays in the list.
const MAX_BARS = 24;

// Recharts is the heaviest dependency in the bundle. Loading it separately keeps it out
// of the initial download; the table below renders immediately either way.
const DividendsChart = lazy(() => import('./DividendsChart'));

interface DividendsProps {
  dividends: DividendsResponse | null;
  loading: boolean;
  error: string | null;
  currency?: string | null;
}

// Dividend history panel for the active symbol: a mini bar chart of recent payouts plus
// the full list (most recent first). Renders its own loading, error and empty states.
// An empty history is normal (many companies pay no dividends), not an error.
// `currency` (from the symbol's overview) labels the amount column; optional since it may
// still be loading or unavailable — the amounts render fine without it.
function Dividends({ dividends, loading, error, currency }: DividendsProps) {
  const events = useMemo(() => dividends?.dividends ?? [], [dividends]);

  // Bars: the most recent MAX_BARS events, oldest-to-newest (left-to-right by ex-date).
  // Recharts scales the bars to the data, so no manual height maths is needed.
  const bars = useMemo(() => events.slice(-MAX_BARS), [events]);

  // List: newest first, so the most relevant rows are on top without scrolling.
  const rows = useMemo(() => [...events].reverse(), [events]);

  if (loading || error) return <Panel loading={loading && 'Loading dividends…'} error={error} />;
  if (!dividends) return null;

  return (
    <Panel>
      <h2 className="mb-3 text-base font-semibold">Dividends</h2>

      {events.length === 0 ? (
        <p className="text-muted-foreground text-sm">No dividend history for this symbol.</p>
      ) : (
        <>
          <Suspense fallback={<div className="mb-4 h-20 w-full" aria-hidden="true" />}>
            <DividendsChart bars={bars} />
          </Suspense>

          <div className="max-h-55 overflow-y-auto">
            <Table>
              <TableCaption className="sr-only">Dividend history</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-muted-foreground font-normal">Ex-date</TableHead>
                  <TableHead className="text-muted-foreground text-right font-normal">
                    Amount{currency ? ` (${currency})` : ''}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((event, i) => (
                  <TableRow key={`${event.ex_date}-${i}`}>
                    <TableCell className="whitespace-nowrap">{event.ex_date}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {event.amount.toFixed(2)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </Panel>
  );
}

export default Dividends;
