import { useMemo, useState } from 'react';
import { Panel, PanelError, PanelMessage } from '@/components/Panel';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { FilingsResponse } from '@/lib/types';

// Sentinel for the "show every form type" filter option.
const ALL = 'ALL';

// A native <select> rather than the shadcn/Radix one: it's a single-purpose filter, and
// the native control gets platform pickers on mobile and full keyboard support for free.
const selectClasses =
  'border-input bg-background rounded-md border px-2 py-1 text-sm ' +
  'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none';

interface FilingsProps {
  filings: FilingsResponse | null;
  loading: boolean;
  error: string | null;
}

// Recent SEC filings panel for the active symbol: a form-type filter plus a list linking
// out to each filing's document. Renders its own loading, error and empty states (the
// error carries the backend's friendly message for unsupported non-US symbols).
function Filings({ filings, loading, error }: FilingsProps) {
  const [form, setForm] = useState<string>(ALL);

  // Normalize to an array once so the render path and memos below share a stable value
  // (a fresh `[]` fallback each render would churn the memo dependencies).
  const items = useMemo(
    () => (Array.isArray(filings?.filings) ? filings.filings : []),
    [filings],
  );

  // Distinct form types present, for the filter dropdown (kept in first-seen order,
  // which is roughly most-recent first since the backend returns newest filings first).
  const formTypes = useMemo(() => [...new Set(items.map(f => f.form))], [items]);

  // The selected form can go stale when the symbol changes (its filings may not include
  // that form). Fall back to ALL so we never filter to an empty table nor bind the
  // <select> to a value that isn't one of its options.
  const activeForm = formTypes.includes(form) ? form : ALL;

  const visible = useMemo(
    () => (activeForm === ALL ? items : items.filter(f => f.form === activeForm)),
    [items, activeForm],
  );

  if (loading) return <PanelMessage>Loading filings…</PanelMessage>;
  if (error) return <PanelError message={error} />;
  if (!filings) return null;

  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">SEC filings</h2>
        {items.length > 0 && (
          <label className="text-muted-foreground text-sm">
            Form:{' '}
            <select
              className={selectClasses}
              value={activeForm}
              onChange={e => setForm(e.target.value)}
              aria-label="Filter by form type"
            >
              <option value={ALL}>All</option>
              {formTypes.map(type => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No recent filings for this symbol.</p>
      ) : (
        <div className="max-h-65 overflow-y-auto">
          <Table>
            <TableCaption className="sr-only">Recent SEC filings</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="text-muted-foreground font-normal">Form</TableHead>
                <TableHead className="text-muted-foreground font-normal">Filed</TableHead>
                <TableHead className="text-muted-foreground font-normal">Document</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((filing, i) => (
                <TableRow key={`${filing.url}-${i}`}>
                  <TableCell className="whitespace-nowrap">{filing.form}</TableCell>
                  <TableCell className="whitespace-nowrap">{filing.filed_date}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <a
                      className="text-primary hover:underline"
                      href={filing.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View ${filing.form} filed ${filing.filed_date} (opens in a new tab)`}
                    >
                      View ↗
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

export default Filings;
