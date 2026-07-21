import SegmentedControl from './SegmentedControl';

// Chart ranges. Keep in sync with the backend `main.Period` enum — a token not
// accepted there would 422 at request time.
const OPTIONS = ['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'].map(value => ({
  value,
  label: value,
}));

// Period toggle. Calls onSelect(period) when a range is picked.
function PeriodSelector({ period, onSelect, disabled }) {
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
