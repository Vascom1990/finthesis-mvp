import { useMemo } from 'react'
import { Panel } from '@/components/Panel'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { DividendsResponse } from './api'

// Window for the "Trailing 12mo total" stat below.
const TTM_DAYS = 365

interface DividendsProps {
  dividends: DividendsResponse | null
  loading: boolean
  error: string | null
  currency?: string | null
}

// Dividend history panel for the active symbol: summary stats (trailing-12-month total,
// latest payment) up front, then the full list (most recent first) — the pattern used by
// Yahoo Finance/Seeking Alpha (stats first, table as supporting detail) rather than
// leading with a chart. Renders its own loading, error and empty states. An empty history
// is normal (many companies pay no dividends), not an error. `currency` (from the
// symbol's overview) labels the amounts; optional since it may still be loading or
// unavailable — the amounts render fine without it.
function Dividends({ dividends, loading, error, currency }: DividendsProps) {
  const events = useMemo(() => dividends?.dividends ?? [], [dividends])

  // Newest first, so the most relevant rows — and the "latest payment" stat — are the
  // first ones encountered without scanning the whole list.
  const rows = useMemo(() => [...events].reverse(), [events])

  const ttmTotal = useMemo(() => {
    const cutoff = Date.now() - TTM_DAYS * 24 * 60 * 60 * 1000
    return events
      .filter((event) => new Date(event.ex_date).getTime() >= cutoff)
      .reduce((sum, event) => sum + event.amount, 0)
  }, [events])

  if (loading || error) return <Panel loading={loading && 'Loading dividends…'} error={error} />
  if (!dividends) return null

  const latest = rows[0]
  const currencySuffix = currency ? ` ${currency}` : ''

  return (
    <Panel>
      <h2 className="mb-3 text-base font-semibold">Dividends</h2>

      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No dividend history for this symbol.</p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>
              <span className="text-muted-foreground">Trailing 12mo total: </span>
              <span className="font-medium">{`${ttmTotal.toFixed(2)}${currencySuffix}`}</span>
            </span>
            <span>
              <span className="text-muted-foreground">Latest: </span>
              <span className="font-medium">{`${latest.amount.toFixed(2)}${currencySuffix} (${latest.ex_date})`}</span>
            </span>
          </div>

          <div className="max-h-55 overflow-y-auto">
            <Table>
              <TableCaption className="sr-only">Dividend history</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className="font-normal text-muted-foreground">Ex-date</TableHead>
                  <TableHead className="text-right font-normal text-muted-foreground">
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
  )
}

export default Dividends
