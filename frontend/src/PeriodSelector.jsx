import { COLORS } from './theme';

// Chart ranges. Keep in sync with the backend `main.Period` enum — a token not
// accepted there would 422 at request time.
const PERIODS = ['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'];

const groupStyle = { display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '12px' };
const baseButtonStyle = {
  padding: '4px 10px',
  fontSize: '14px',
  borderRadius: '6px',
  border: `1px solid ${COLORS.border}`,
  backgroundColor: COLORS.surface,
  color: COLORS.textMuted,
  cursor: 'pointer',
};
const activeButtonStyle = {
  ...baseButtonStyle,
  backgroundColor: COLORS.accent,
  color: COLORS.textOnAccent,
  borderColor: COLORS.accent,
};

// Period toggle. Calls onSelect(period) when a range is picked.
function PeriodSelector({ period, onSelect, disabled }) {
  return (
    <div style={groupStyle} role="group" aria-label="Chart range">
      {PERIODS.map(value => {
        const active = value === period;
        return (
          <button
            key={value}
            type="button"
            style={active ? activeButtonStyle : baseButtonStyle}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onSelect(value)}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

export default PeriodSelector;
