import { Bar, BarChart, XAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import type { DividendEvent } from './api';

const chartConfig = {
  amount: {
    label: 'Dividend',
    color: 'var(--primary)',
  },
} satisfies ChartConfig;

// Split into its own module so Recharts can be code-split out of the initial bundle —
// see the lazy import in Dividends.tsx.
function DividendsChart({ bars }: { bars: DividendEvent[] }) {
  return (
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
  );
}

export default DividendsChart;
