import SegmentedControl from '@/components/SegmentedControl';
import { PERIODS, type Period } from '@/lib/types';

// Chart ranges. `PERIODS` mirrors the backend `main.Period` enum — a token not
// accepted there would 422 at request time.
const OPTIONS = PERIODS.map(value => ({ value, label: value }));

interface PeriodSelectorProps {
  period: Period;
  onSelect: (period: Period) => void;
  disabled?: boolean;
}

// Period toggle. Calls onSelect(period) when a range is picked.
function PeriodSelector({ period, onSelect, disabled }: PeriodSelectorProps) {
  return (
    <SegmentedControl
      options={OPTIONS}
      value={period}
      onSelect={onSelect}
      ariaLabel="Chart range"
      disabled={disabled}
    />
  );
}

export default PeriodSelector;
