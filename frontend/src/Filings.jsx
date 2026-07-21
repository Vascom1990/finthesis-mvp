import { useMemo, useState } from 'react';
import {
  COLORS,
  panelStyle,
  mutedTextStyle,
  errorTextStyle,
  tableStyle,
  tableRowBorder,
  srOnlyStyle,
} from './theme';

// Sentinel for the "show every form type" filter option.
const ALL = 'ALL';

const headerRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: '12px',
  marginBottom: '12px',
  flexWrap: 'wrap',
};
const headingStyle = { margin: 0, fontSize: '16px' };
const selectStyle = {
  backgroundColor: COLORS.page,
  color: COLORS.text,
  border: `1px solid ${COLORS.border}`,
  borderRadius: '6px',
  padding: '4px 8px',
  fontSize: '14px',
};

const scrollStyle = { overflowX: 'auto', maxHeight: '260px', overflowY: 'auto' };
const thStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const tdStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const linkStyle = { color: COLORS.accent };

// Recent SEC filings panel for the active symbol: a form-type filter plus a list linking
// out to each filing's document. Renders its own loading, error and empty states (the
// error carries the backend's friendly message for unsupported non-US symbols).
function Filings({ filings, loading, error }) {
  const [form, setForm] = useState(ALL);

  // Normalize to an array once so the render path and memos below share a stable value
  // (a fresh `[]` fallback each render would churn the memo dependencies).
  const items = useMemo(
    () => (Array.isArray(filings?.filings) ? filings.filings : []),
    [filings],
  );

  // Distinct form types present, for the filter dropdown (kept in first-seen order,
  // which is roughly most-recent first since the backend returns newest filings first).
  const formTypes = useMemo(() => [...new Set(items.map(f => f.form))], [items]);

  // The selected form can go stale when the symbol changes (its filings may not include
  // that form). Fall back to ALL so we never filter to an empty table nor bind the
  // <select> to a value that isn't one of its options.
  const activeForm = formTypes.includes(form) ? form : ALL;

  const visible = useMemo(
    () => (activeForm === ALL ? items : items.filter(f => f.form === activeForm)),
    [items, activeForm],
  );

  if (loading) return <div style={panelStyle}><p style={mutedTextStyle}>Loading filings…</p></div>;
  if (error) return <div style={panelStyle}><p style={errorTextStyle}>{error}</p></div>;
  if (!filings) return null;

  return (
    <div style={panelStyle}>
      <div style={headerRowStyle}>
        <h2 style={headingStyle}>SEC filings</h2>
        {items.length > 0 && (
          <label style={mutedTextStyle}>
            Form:{' '}
            <select
              style={selectStyle}
              value={activeForm}
              onChange={e => setForm(e.target.value)}
              aria-label="Filter by form type"
            >
              <option value={ALL}>All</option>
              {formTypes.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {items.length === 0 ? (
        <p style={mutedTextStyle}>No recent filings for this symbol.</p>
      ) : (
        <div style={scrollStyle}>
          <table style={tableStyle}>
            <caption style={srOnlyStyle}>Recent SEC filings</caption>
            <thead>
              <tr>
                <th style={thStyle}>Form</th>
                <th style={thStyle}>Filed</th>
                <th style={thStyle}>Document</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((filing, i) => (
                <tr key={`${filing.url}-${i}`} style={tableRowBorder}>
                  <td style={tdStyle}>{filing.form}</td>
                  <td style={tdStyle}>{filing.filed_date}</td>
                  <td style={tdStyle}>
                    <a
                      style={linkStyle}
                      href={filing.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View ${filing.form} filed ${filing.filed_date} (opens in a new tab)`}
                    >
                      View ↗
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default Filings;
