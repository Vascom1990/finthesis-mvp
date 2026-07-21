import { useState } from 'react';
import { Panel, PanelError, PanelMessage } from '@/components/Panel';
import SegmentedControl, { type SegmentedOption } from '@/components/SegmentedControl';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type {
  PeriodType,
  StatementKind,
  StatementSection,
  StatementsResponse,
} from '@/lib/types';

// The three statement tabs. `value` matches the backend response fields.
const TABS: readonly SegmentedOption<StatementKind>[] = [
  { value: 'income', label: 'Income' },
  { value: 'balance', label: 'Balance' },
  { value: 'cash_flow', label: 'Cash Flow' },
];
const PERIOD_TYPES: readonly SegmentedOption<PeriodType>[] = [
  { value: 'annual', label: 'Annual' },
  { value: 'quarterly', label: 'Quarterly' },
];

const EMPTY_SECTION: StatementSection = { periods: [], line_items: [] };

// Compact currency: 1_234_567_890 -> "1.23B". Small magnitudes (e.g. EPS) keep 2 decimals.
function formatValue(value: number | undefined, unit: string) {
  if (typeof value !== 'number') return '—';
  if (unit === 'USD/shares') return value.toFixed(2);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K`;
  return `${sign}${abs.toFixed(2)}`;
}

function StatementTable({ section, caption }: { section: StatementSection; caption: string }) {
  const { periods, line_items: lineItems } = section;
  if (!periods.length || !lineItems.length) {
    return <p className="text-muted-foreground text-sm">No data available for this statement.</p>;
  }
  return (
    <Table>
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead className="text-muted-foreground font-normal">Line item</TableHead>
          {periods.map(period => (
            <TableHead key={period} className="text-muted-foreground text-right font-normal whitespace-nowrap">
              {period}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lineItems.map(item => (
          <TableRow key={item.label}>
            <TableCell className="whitespace-nowrap">{item.label}</TableCell>
            {periods.map(period => (
              <TableCell key={period} className="text-right whitespace-nowrap">
                {formatValue(item.values[period], item.unit)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

interface StatementsProps {
  statements: StatementsResponse | null;
  loading: boolean;
  error: string | null;
}

// Financial statements panel: tabs (income / balance / cash-flow) and an annual/quarterly
// toggle. Renders its own loading and error states (the error carries the backend's
// friendly message for unsupported non-US symbols).
function Statements({ statements, loading, error }: StatementsProps) {
  const [tab, setTab] = useState<StatementKind>('income');
  const [periodType, setPeriodType] = useState<PeriodType>('annual');

  if (loading) return <PanelMessage>Loading statements…</PanelMessage>;
  if (error) return <PanelError message={error} />;
  if (!statements) return null;

  const section = statements[tab]?.[periodType] ?? EMPTY_SECTION;
  const tabLabel = TABS.find(t => t.value === tab)?.label ?? tab;
  const periodLabel = PERIOD_TYPES.find(p => p.value === periodType)?.label ?? periodType;

  return (
    <Panel>
      <div className="flex flex-wrap justify-between gap-3">
        <SegmentedControl options={TABS} value={tab} onSelect={setTab} ariaLabel="Statement type" />
        <SegmentedControl
          options={PERIOD_TYPES}
          value={periodType}
          onSelect={setPeriodType}
          ariaLabel="Reporting period"
        />
      </div>
      <StatementTable section={section} caption={`${tabLabel} statement — ${periodLabel}`} />
    </Panel>
  );
}

export default Statements;
