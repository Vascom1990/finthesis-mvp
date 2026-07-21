import { COLORS } from './theme';

const panelStyle = {
  width: '100%',
  maxWidth: '600px',
  boxSizing: 'border-box',
  padding: '16px',
  marginBottom: '16px',
  borderRadius: '8px',
  border: `1px solid ${COLORS.border}`,
  backgroundColor: COLORS.surface,
  textAlign: 'left',
};
const headerRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: '12px',
};
const nameStyle = { margin: 0, fontSize: '18px' };
const priceStyle = { fontSize: '22px', fontWeight: 'bold' };
const metaStyle = { margin: '4px 0 12px', color: COLORS.textMuted, fontSize: '14px' };
const statsRowStyle = {
  display: 'flex',
  gap: '16px',
  flexWrap: 'wrap',
  color: COLORS.textMuted,
  fontSize: '14px',
};
const mutedStyle = { color: COLORS.textMuted };
const errorStyle = { color: COLORS.error };
const upStyle = { color: COLORS.up };
const downStyle = { color: COLORS.down };

function formatNumber(value) {
  return typeof value === 'number' ? value.toFixed(2) : '—';
}

// Quote + profile panel for the active symbol. Renders its own loading and error states.
function Overview({ overview, loading, error }) {
  if (loading) return <p style={mutedStyle}>Loading overview…</p>;
  if (error) return <p style={errorStyle}>{error}</p>;
  if (!overview) return null;

  const { symbol, name, exchange, sector, currency } = overview;
  const { price, change, change_percent: changePercent, day_low: dayLow, day_high: dayHigh } = overview;

  const hasChange = typeof change === 'number';
  const changeStyle = !hasChange ? mutedStyle : change >= 0 ? upStyle : downStyle;
  const sign = hasChange && change >= 0 ? '+' : '';

  const metaParts = [symbol, exchange, sector].filter(Boolean).join(' · ');

  return (
    <div style={panelStyle}>
      <div style={headerRowStyle}>
        <h2 style={nameStyle}>{name || symbol}</h2>
        <span style={priceStyle}>
          {formatNumber(price)}
          {currency ? <span style={mutedStyle}> {currency}</span> : null}
        </span>
      </div>

      <p style={metaStyle}>{metaParts}</p>

      <div style={statsRowStyle}>
        {hasChange && (
          <span style={changeStyle}>
            {sign}
            {formatNumber(change)} ({sign}
            {formatNumber(changePercent)}%)
          </span>
        )}
        <span>
          Day range: {formatNumber(dayLow)} – {formatNumber(dayHigh)}
        </span>
      </div>
    </div>
  );
}

export default Overview;
