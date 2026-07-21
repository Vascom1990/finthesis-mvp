import { useState } from 'react';
import {
  COLORS,
  panelStyle,
  mutedTextStyle,
  errorTextStyle,
  tableStyle,
  tableRowBorder,
  srOnlyStyle,
} from './theme';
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

const controlsRowStyle = { display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' };
const scrollStyle = { overflowX: 'auto' };
const thLabelStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const thPeriodStyle = { textAlign: 'right', padding: '6px 8px', color: COLORS.textMuted, whiteSpace: 'nowrap' };
const tdLabelStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const tdValueStyle = { padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap' };
const mutedStyle = mutedTextStyle;
const errorStyle = errorTextStyle;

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
            <tr key={item.label} style={tableRowBorder}>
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
