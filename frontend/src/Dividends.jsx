import { useMemo } from 'react';
import { COLORS, panelStyle } from './theme';

// Most recent events shown in the mini bar chart; the full history stays in the list.
const MAX_BARS = 24;

const headingStyle = { margin: '0 0 12px', fontSize: '16px' };
const mutedStyle = { color: COLORS.textMuted };
const errorStyle = { color: COLORS.error };

const chartStyle = {
  display: 'flex',
  alignItems: 'flex-end',
  gap: '3px',
  height: '80px',
  marginBottom: '16px',
};
const barStyle = {
  flex: 1,
  minWidth: '2px',
  backgroundColor: COLORS.accent,
  borderRadius: '2px 2px 0 0',
};

const scrollStyle = { overflowX: 'auto', maxHeight: '220px', overflowY: 'auto' };
const tableStyle = { borderCollapse: 'collapse', width: '100%', fontSize: '14px' };
const thDateStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const thAmountStyle = { textAlign: 'right', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const rowBorder = { borderTop: `1px solid ${COLORS.border}` };
const tdDateStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const tdAmountStyle = { padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap' };

// Dividend history panel for the active symbol: a mini bar chart of recent payouts plus
// the full list (most recent first). Renders its own loading, error and empty states.
// An empty history is normal (many companies pay no dividends), not an error.
// `currency` (from the symbol's overview) labels the amount column; optional since it may
// still be loading or unavailable — the amounts render fine without it.
function Dividends({ dividends, loading, error, currency }) {
  const events = dividends?.dividends;

  // Bars: the most recent MAX_BARS events, oldest-to-newest (left-to-right by ex-date).
  const bars = useMemo(() => {
    if (!Array.isArray(events) || events.length === 0) return [];
    const recent = events.slice(-MAX_BARS);
    const max = Math.max(...recent.map(e => e.amount), 0);
    return recent.map(e => ({
      ...e,
      // Guard against a zero/negative max so every bar stays visible.
      heightPct: max > 0 ? Math.max((e.amount / max) * 100, 4) : 0,
    }));
  }, [events]);

  // List: newest first, so the most relevant rows are on top without scrolling.
  const rows = useMemo(
    () => (Array.isArray(events) ? [...events].reverse() : []),
    [events],
  );

  if (loading) return <div style={panelStyle}><p style={mutedStyle}>Loading dividends…</p></div>;
  if (error) return <div style={panelStyle}><p style={errorStyle}>{error}</p></div>;
  if (!dividends) return null;

  return (
    <div style={panelStyle}>
      <h2 style={headingStyle}>Dividends</h2>

      {events.length === 0 ? (
        <p style={mutedStyle}>No dividend history for this symbol.</p>
      ) : (
        <>
          <div style={chartStyle} role="img" aria-label="Recent dividend amounts">
            {bars.map((bar, i) => (
              <div
                key={`${bar.ex_date}-${i}`}
                style={{ ...barStyle, height: `${bar.heightPct}%` }}
                title={`${bar.ex_date}: ${bar.amount.toFixed(2)}`}
              />
            ))}
          </div>

          <div style={scrollStyle}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thDateStyle}>Ex-date</th>
                  <th style={thAmountStyle}>Amount{currency ? ` (${currency})` : ''}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((event, i) => (
                  <tr key={`${event.ex_date}-${i}`} style={rowBorder}>
                    <td style={tdDateStyle}>{event.ex_date}</td>
                    <td style={tdAmountStyle}>{event.amount.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default Dividends;
