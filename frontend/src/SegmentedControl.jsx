import { COLORS } from './theme';

// A button-group toggle shared by the period/statement selectors.
// options: [{ value, label }]; calls onSelect(value) when a button is picked.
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

function SegmentedControl({ options, value, onSelect, ariaLabel, disabled = false }) {
  return (
    <div style={groupStyle} role="group" aria-label={ariaLabel}>
      {options.map(option => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            style={active ? activeButtonStyle : baseButtonStyle}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedControl;
