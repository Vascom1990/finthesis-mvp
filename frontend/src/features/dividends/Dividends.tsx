import { useMemo } from 'react';
import { Bar, BarChart, XAxis } from 'recharts';
import { Panel, PanelError, PanelMessage } from '@/components/Panel';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { DividendsResponse } from '@/lib/types';

// Most recent events shown in the mini bar chart; the full history stays in the list.
const MAX_BARS = 24;

const chartConfig = {
  amount: {
    label: 'Dividend',
    color: 'var(--primary)',
  },
} satisfies ChartConfig;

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

  if (loading) return <PanelMessage>Loading dividends…</PanelMessage>;
  if (error) return <PanelError message={error} />;
  if (!dividends) return null;

  return (
    <Panel>
      <h2 className="mb-3 text-base font-semibold">Dividends</h2>

      {events.length === 0 ? (
        <p className="text-muted-foreground text-sm">No dividend history for this symbol.</p>
      ) : (
        <>
          <ChartContainer
            config={chartConfig}
            className="mb-4 aspect-auto h-20 w-full"
            role="img"
            aria-label="Recent dividend amounts"
          >
            <BarChart data={bars} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <XAxis dataKey="ex_date" hide />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelKey="ex_date"
                    formatter={value => (value as number).toFixed(2)}
                  />
                }
              />
              <Bar dataKey="amount" fill="var(--color-amount)" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ChartContainer>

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
