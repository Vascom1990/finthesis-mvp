import { Panel, PanelError, PanelMessage } from '@/components/Panel';
import { cn } from '@/lib/utils';
import type { Overview as OverviewData } from '@/lib/types';

interface OverviewProps {
  overview: OverviewData | null;
  loading: boolean;
  error: string | null;
}

function formatNumber(value: number | null | undefined) {
  return typeof value === 'number' ? value.toFixed(2) : '—';
}

// Quote + profile panel for the active symbol. Renders its own loading and error states.
function Overview({ overview, loading, error }: OverviewProps) {
  if (loading) return <PanelMessage>Loading overview…</PanelMessage>;
  if (error) return <PanelError message={error} />;
  if (!overview) return null;

  const { symbol, name, exchange, sector, currency } = overview;
  const {
    price,
    change,
    change_percent: changePercent,
    day_low: dayLow,
    day_high: dayHigh,
  } = overview;

  const hasChange = typeof change === 'number';
  const sign = hasChange && change >= 0 ? '+' : '';

  const metaParts = [symbol, exchange, sector].filter(Boolean).join(' · ');

  return (
    <Panel>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{name || symbol}</h2>
        <span className="text-[22px] font-bold">
          {formatNumber(price)}
          {currency ? <span className="text-muted-foreground"> {currency}</span> : null}
        </span>
      </div>

      <p className="text-muted-foreground mt-1 mb-3 text-sm">{metaParts}</p>

      <div className="text-muted-foreground flex flex-wrap gap-4 text-sm">
        {hasChange && (
          <span className={cn(change >= 0 ? 'text-up' : 'text-down')}>
            {sign}
            {formatNumber(change)} ({sign}
            {formatNumber(changePercent)}%)
          </span>
        )}
        <span>
          Day range: {formatNumber(dayLow)} – {formatNumber(dayHigh)}
        </span>
      </div>
    </Panel>
  );
}

export default Overview;
