import { useMemo, useState } from 'react';
import { COLORS, panelStyle } from './theme';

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
const mutedStyle = { color: COLORS.textMuted };
const errorStyle = { color: COLORS.error };
const selectStyle = {
  backgroundColor: COLORS.page,
  color: COLORS.text,
  border: `1px solid ${COLORS.border}`,
  borderRadius: '6px',
  padding: '4px 8px',
  fontSize: '14px',
};

const scrollStyle = { overflowX: 'auto', maxHeight: '260px', overflowY: 'auto' };
const tableStyle = { borderCollapse: 'collapse', width: '100%', fontSize: '14px' };
const thStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const rowBorder = { borderTop: `1px solid ${COLORS.border}` };
const tdStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const linkStyle = { color: COLORS.accent };

// Recent SEC filings panel for the active symbol: a form-type filter plus a list linking
// out to each filing's document. Renders its own loading, error and empty states (the
// error carries the backend's friendly message for unsupported non-US symbols).
function Filings({ filings, loading, error }) {
  const [form, setForm] = useState(ALL);

  const items = filings?.filings;

  // Distinct form types present, for the filter dropdown (kept in first-seen order,
  // which is roughly most-recent first since the backend returns newest filings first).
  const formTypes = useMemo(() => {
    if (!Array.isArray(items)) return [];
    return [...new Set(items.map(f => f.form))];
  }, [items]);

  const visible = useMemo(() => {
    if (!Array.isArray(items)) return [];
    return form === ALL ? items : items.filter(f => f.form === form);
  }, [items, form]);

  if (loading) return <div style={panelStyle}><p style={mutedStyle}>Loading filings…</p></div>;
  if (error) return <div style={panelStyle}><p style={errorStyle}>{error}</p></div>;
  if (!filings) return null;

  return (
    <div style={panelStyle}>
      <div style={headerRowStyle}>
        <h2 style={headingStyle}>SEC filings</h2>
        {items.length > 0 && (
          <label style={mutedStyle}>
            Form:{' '}
            <select
              style={selectStyle}
              value={form}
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
        <p style={mutedStyle}>No recent filings for this symbol.</p>
      ) : (
        <div style={scrollStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Form</th>
                <th style={thStyle}>Filed</th>
                <th style={thStyle}>Document</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((filing, i) => (
                <tr key={`${filing.url}-${i}`} style={rowBorder}>
                  <td style={tdStyle}>{filing.form}</td>
                  <td style={tdStyle}>{filing.filed_date}</td>
                  <td style={tdStyle}>
                    <a
                      style={linkStyle}
                      href={filing.url}
                      target="_blank"
                      rel="noopener noreferrer"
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
