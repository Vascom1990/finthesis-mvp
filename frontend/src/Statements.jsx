import { useState } from 'react';
import { COLORS } from './theme';
import SegmentedControl from './SegmentedControl';

// The three statement tabs. `value` matches the backend response fields.
const TABS = [
  { value: 'income', label: 'Income' },
  { value: 'balance', label: 'Balance' },
  { value: 'cash_flow', label: 'Cash Flow' },
];
const PERIOD_TYPES = [
  { value: 'annual', label: 'Annual' },
  { value: 'quarterly', label: 'Quarterly' },
];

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
const controlsRowStyle = { display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' };
const scrollStyle = { overflowX: 'auto' };
const tableStyle = { borderCollapse: 'collapse', width: '100%', fontSize: '14px' };
const thLabelStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const thPeriodStyle = { textAlign: 'right', padding: '6px 8px', color: COLORS.textMuted, whiteSpace: 'nowrap' };
const rowBorder = { borderTop: `1px solid ${COLORS.border}` };
const tdLabelStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const tdValueStyle = { padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap' };
const mutedStyle = { color: COLORS.textMuted };
const errorStyle = { color: COLORS.error };
// Visually hidden, but read by assistive tech so the table has an accessible name.
const srOnlyStyle = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

// Compact currency: 1_234_567_890 -> "1.23B". Small magnitudes (e.g. EPS) keep 2 decimals.
function formatValue(value, unit) {
  if (typeof value !== 'number') return '—';
  if (unit === 'USD/shares') return value.toFixed(2);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K`;
  return `${sign}${abs.toFixed(2)}`;
}

function StatementTable({ section, caption }) {
  const { periods, line_items: lineItems } = section;
  if (!periods.length || !lineItems.length) {
    return <p style={mutedStyle}>No data available for this statement.</p>;
  }
  return (
    <div style={scrollStyle}>
      <table style={tableStyle}>
        <caption style={srOnlyStyle}>{caption}</caption>
        <thead>
          <tr>
            <th style={thLabelStyle}>Line item</th>
            {periods.map(period => (
              <th key={period} style={thPeriodStyle}>{period}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lineItems.map(item => (
            <tr key={item.label} style={rowBorder}>
              <td style={tdLabelStyle}>{item.label}</td>
              {periods.map(period => (
                <td key={period} style={tdValueStyle}>
                  {formatValue(item.values[period], item.unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Financial statements panel: tabs (income / balance / cash-flow) and an annual/quarterly
// toggle. Renders its own loading and error states (the error carries the backend's
// friendly message for unsupported non-US symbols).
function Statements({ statements, loading, error }) {
  const [tab, setTab] = useState('income');
  const [periodType, setPeriodType] = useState('annual');

  if (loading) return <p style={mutedStyle}>Loading statements…</p>;
  if (error) return <p style={errorStyle}>{error}</p>;
  if (!statements) return null;

  const section = statements[tab]?.[periodType] ?? { periods: [], line_items: [] };
  const tabLabel = TABS.find(t => t.value === tab)?.label ?? tab;
  const periodLabel = PERIOD_TYPES.find(p => p.value === periodType)?.label ?? periodType;

  return (
    <div style={panelStyle}>
      <div style={controlsRowStyle}>
        <SegmentedControl options={TABS} value={tab} onSelect={setTab} ariaLabel="Statement type" />
        <SegmentedControl options={PERIOD_TYPES} value={periodType} onSelect={setPeriodType} ariaLabel="Reporting period" />
      </div>
      <StatementTable section={section} caption={`${tabLabel} statement — ${periodLabel}`} />
    </div>
  );
}

export default Statements;
