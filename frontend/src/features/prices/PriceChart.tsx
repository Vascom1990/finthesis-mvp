import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import type { HistoryPoint } from '@/lib/types';

// `color` drives both the line and the gradient fill via the --color-price CSS variable
// that ChartContainer emits, so the series colour stays tied to the design tokens.
const chartConfig = {
  price: {
    label: 'Price',
    color: 'var(--primary)',
  },
} satisfies ChartConfig;

interface PriceChartProps {
  history: HistoryPoint[];
}

// Renders an area chart of the given history points.
//
// Ticks are thinned to ~6 labels regardless of range, so a MAX view doesn't collapse the
// axis into unreadable overlapping dates.
function tickInterval(pointCount: number) {
  return Math.max(Math.floor(pointCount / 6), 0);
}

function PriceChart({ history }: PriceChartProps) {
  return (
    <ChartContainer config={chartConfig} className="h-100 w-full max-w-150">
      <AreaChart data={history} margin={{ left: 4, right: 4, top: 4, bottom: 4 }}>
        <defs>
          <linearGradient id="fillPrice" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-price)" stopOpacity={0.4} />
            <stop offset="95%" stopColor="var(--color-price)" stopOpacity={0.05} />
          </linearGradient>
        </defs>

        <CartesianGrid vertical={false} />

        <XAxis
          dataKey="time"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          interval={tickInterval(history.length)}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={56}
          // A price axis shouldn't be forced through zero — let it frame the actual range.
          domain={['auto', 'auto']}
          tickFormatter={value => (value as number).toFixed(2)}
        />

        <ChartTooltip
          content={
            <ChartTooltipContent
              labelKey="time"
              formatter={value => (value as number).toFixed(2)}
            />
          }
        />

        <Area
          dataKey="value"
          name="price"
          type="monotone"
          stroke="var(--color-price)"
          strokeWidth={2}
          fill="url(#fillPrice)"
          dot={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

export default PriceChart;
