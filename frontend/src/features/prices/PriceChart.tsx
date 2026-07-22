import { Fragment, useCallback, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  Brush,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Button } from '@/components/ui/button';
import ChartModeSelector from './ChartModeSelector';
import { candleGeometry } from './candle';
import { showsArea, showsCandles, type ChartMode } from './chartMode';
import type { HistoryPoint } from './api';

// Recharts has no candlestick series. A candle is drawn as a Bar whose value is the
// [low, high] range — Recharts then hands the shape a pixel box spanning that range,
// and the shape maps open/close into it. Colour comes from the tokens ChartContainer
// re-exports, so the palette stays owned by index.css.
const chartConfig = {
  price: { label: 'Price', color: 'var(--primary)' },
  up: { label: 'Up', color: 'var(--up)' },
  down: { label: 'Down', color: 'var(--down)' },
} satisfies ChartConfig;

// Zooming below this many candles is treated as a stray click rather than a selection.
const MIN_ZOOM_CANDLES = 3;

// Stacked mode draws two charts; this ties their brush and tooltip together.
const SYNC_ID = 'price-history';

// Thins ticks to ~6 labels regardless of range, so a MAX view doesn't collapse the axis
// into unreadable overlapping dates.
function tickInterval(pointCount: number) {
  return Math.max(Math.floor(pointCount / 6), 0);
}

// One candle: a wick spanning low→high and a body spanning open→close.
function Candle({ x, y, width, height, payload }: BarShapeProps) {
  const point: HistoryPoint | undefined = payload;
  if (!point) return null;

  const body = candleGeometry({ y, height }, point);
  const colour = body.rising ? 'var(--color-up)' : 'var(--color-down)';
  const centre = x + width / 2;

  return (
    <g className="candle">
      <line x1={centre} x2={centre} y1={y} y2={y + height} stroke={colour} strokeWidth={1} />
      <rect x={x} y={body.top} width={Math.max(width, 1)} height={body.height} fill={colour} />
    </g>
  );
}

interface CandleTooltipProps {
  active?: boolean;
  payload?: { payload: HistoryPoint }[];
}

// The shadcn tooltip renders one row per series; a candle is four numbers from a single
// series, so it needs its own body. Container styling matches ChartTooltipContent.
function CandleTooltip({ active, payload }: CandleTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className="border-border/50 bg-background grid min-w-[8rem] items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{point.time}</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        {(['open', 'high', 'low', 'close'] as const).map(leg => (
          <Fragment key={leg}>
            <span className="text-muted-foreground capitalize">{leg}</span>
            <span className="text-right tabular-nums">{point[leg].toFixed(2)}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

interface PriceChartProps {
  history: HistoryPoint[];
  /** Initial chart type; the selector takes over from there. */
  defaultMode?: ChartMode;
}

// Price history chart. Four types (candles, area, both overlaid, both stacked) share one
// zoom window: drag across a plot to zoom in, or use the brush to narrow the range.
function PriceChart({ history, defaultMode = 'candles' }: PriceChartProps) {
  const [mode, setMode] = useState<ChartMode>(defaultMode);
  // Index window into `history`; null means "everything".
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [selection, setSelection] = useState<{ from: string; to: string | null } | null>(null);

  // A new ticker or period replaces the array, and the old indices would point into data
  // that no longer exists. Reset during render rather than in an effect, so the chart
  // never paints one frame zoomed into the wrong series.
  const [renderedHistory, setRenderedHistory] = useState(history);
  if (renderedHistory !== history) {
    setRenderedHistory(history);
    setRange(null);
    setSelection(null);
  }

  const visible = useMemo(
    () => (range ? history.slice(range.start, range.end + 1) : history),
    [history, range],
  );

  // Candles need the axis to frame low→high, not just the closes, and a price axis
  // shouldn't be forced through zero. Computed with a loop rather than Math.min(...spread)
  // because a MAX range can run to five figures of candles.
  const domain = useMemo<[number, number] | undefined>(() => {
    if (visible.length === 0) return undefined;
    let low = Infinity;
    let high = -Infinity;
    for (const point of visible) {
      if (point.low < low) low = point.low;
      if (point.high > high) high = point.high;
    }
    const padding = (high - low) * 0.05 || Math.max(high * 0.01, 0.5);
    return [low - padding, high + padding];
  }, [visible]);

  // Recharts types activeLabel as string | number (it mirrors the axis value); ours is
  // always the ISO date string used as the x-axis category.
  const handleMouseDown = useCallback((next: { activeLabel?: string | number }) => {
    if (next?.activeLabel != null) setSelection({ from: String(next.activeLabel), to: null });
  }, []);

  const handleMouseMove = useCallback((next: { activeLabel?: string | number }) => {
    const label = next?.activeLabel;
    setSelection(current =>
      current && label != null ? { ...current, to: String(label) } : current,
    );
  }, []);

  const handleMouseUp = useCallback(() => {
    if (!selection?.to) {
      setSelection(null);
      return;
    }
    const from = visible.findIndex(point => point.time === selection.from);
    const to = visible.findIndex(point => point.time === selection.to);
    setSelection(null);
    if (from === -1 || to === -1) return;

    const [lower, upper] = from < to ? [from, to] : [to, from];
    if (upper - lower + 1 < MIN_ZOOM_CANDLES) return;

    // Selection indices are relative to the current window, so re-base them onto `history`.
    const offset = range?.start ?? 0;
    setRange({ start: offset + lower, end: offset + upper });
  }, [selection, visible, range]);

  const withArea = showsArea(mode);
  const withCandles = showsCandles(mode);
  const stacked = mode === 'stacked';

  // Returns the chart element itself rather than a component, so ResponsiveContainer
  // still receives a real Recharts chart child to size.
  const renderChart = ({
    area,
    candles,
    brush,
    hideXAxis = false,
  }: {
    area: boolean;
    candles: boolean;
    brush: boolean;
    hideXAxis?: boolean;
  }) => (
    <ComposedChart
      data={visible}
      margin={{ left: 4, right: 4, top: 4, bottom: 4 }}
      syncId={stacked ? SYNC_ID : undefined}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      <defs>
        <linearGradient id="fillPrice" x1="0" y1="0" x2="0" y2="1">
          {/* Behind candles the fill has to stay faint or it muddies the bodies. */}
          <stop offset="5%" stopColor="var(--color-price)" stopOpacity={candles ? 0.18 : 0.4} />
          <stop offset="95%" stopColor="var(--color-price)" stopOpacity={0.05} />
        </linearGradient>
      </defs>

      <CartesianGrid vertical={false} />

      <XAxis
        dataKey="time"
        hide={hideXAxis}
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        minTickGap={24}
        interval={tickInterval(visible.length)}
      />
      <YAxis
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        width={56}
        domain={domain ?? ['auto', 'auto']}
        allowDataOverflow
        tickFormatter={value => (value as number).toFixed(2)}
      />

      <ChartTooltip
        content={
          candles ? (
            <CandleTooltip />
          ) : (
            <ChartTooltipContent
              labelKey="time"
              formatter={value => (value as number).toFixed(2)}
            />
          )
        }
      />

      {area && (
        <Area
          dataKey="value"
          name="price"
          type="monotone"
          stroke="var(--color-price)"
          strokeWidth={candles ? 1 : 2}
          strokeOpacity={candles ? 0.5 : 1}
          fill="url(#fillPrice)"
          dot={false}
          isAnimationActive={false}
        />
      )}

      {candles && (
        <Bar
          dataKey={(point: HistoryPoint) => [point.low, point.high]}
          shape={(props: BarShapeProps) => <Candle {...props} />}
          isAnimationActive={false}
        />
      )}

      {/* Drag preview: shown only while a selection is in progress. */}
      {selection?.to && (
        <ReferenceArea
          x1={selection.from}
          x2={selection.to}
          fill="var(--color-up)"
          fillOpacity={0.12}
        />
      )}

      {brush && visible.length > 0 && (
        <Brush
          dataKey="time"
          height={26}
          travellerWidth={8}
          stroke="var(--border)"
          fill="var(--card)"
        />
      )}
    </ComposedChart>
  );

  return (
    <div className="max-w-panel relative w-full">
      <ChartModeSelector mode={mode} onSelect={setMode} />

      {range && (
        <Button
          variant="secondary"
          size="sm"
          className="absolute top-0 right-0 z-10"
          onClick={() => setRange(null)}
        >
          Reset zoom
        </Button>
      )}

      {stacked ? (
        // Two panes sharing a syncId, so the brush and tooltip on one drive the other.
        <>
          <ChartContainer config={chartConfig} className="h-40 w-full select-none">
            {renderChart({ area: true, candles: false, brush: false, hideXAxis: true })}
          </ChartContainer>
          <ChartContainer config={chartConfig} className="h-64 w-full select-none">
            {renderChart({ area: false, candles: true, brush: true })}
          </ChartContainer>
        </>
      ) : (
        <ChartContainer config={chartConfig} className="h-100 w-full select-none">
          {renderChart({ area: withArea, candles: withCandles, brush: true })}
        </ChartContainer>
      )}
    </div>
  );
}

export default PriceChart;
