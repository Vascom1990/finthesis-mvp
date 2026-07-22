import SegmentedControl from '@/components/SegmentedControl';
import { CHART_MODES, type ChartMode } from './chartMode';

const OPTIONS = CHART_MODES.map(({ value, label }) => ({ value, label }));

interface ChartModeSelectorProps {
  mode: ChartMode;
  onSelect: (mode: ChartMode) => void;
  disabled?: boolean;
}

// Chart-type toggle: candles, closing-price area, the two overlaid, or stacked panes.
function ChartModeSelector({ mode, onSelect, disabled }: ChartModeSelectorProps) {
  return (
    <SegmentedControl
      options={OPTIONS}
      value={mode}
      onSelect={onSelect}
      ariaLabel="Chart type"
      disabled={disabled}
    />
  );
}

export default ChartModeSelector;
