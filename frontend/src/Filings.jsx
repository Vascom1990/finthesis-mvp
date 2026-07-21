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
import { isNarrative } from './useFilingSentiments';

// Sentiment above/below this magnitude reads as positive/negative; nearer zero is neutral.
const SENTIMENT_THRESHOLD = 0.05;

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
const controlsStyle = { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' };
const selectStyle = {
  backgroundColor: COLORS.page,
  color: COLORS.text,
  border: `1px solid ${COLORS.border}`,
  borderRadius: '6px',
  padding: '4px 8px',
  fontSize: '14px',
};
const buttonStyle = {
  backgroundColor: COLORS.page,
  color: COLORS.text,
  border: `1px solid ${COLORS.border}`,
  borderRadius: '6px',
  padding: '4px 10px',
  fontSize: '13px',
  cursor: 'pointer',
};
const buttonDisabledStyle = { ...buttonStyle, opacity: 0.6, cursor: 'default' };

const scrollStyle = { overflowX: 'auto', maxHeight: '260px', overflowY: 'auto' };
const thStyle = { textAlign: 'left', padding: '6px 8px', color: COLORS.textMuted, fontWeight: 'normal' };
const tdStyle = { padding: '6px 8px', whiteSpace: 'nowrap' };
const linkStyle = { color: COLORS.accent };
const noteStyle = { ...mutedTextStyle, margin: '10px 2px 0', fontSize: '12px', lineHeight: 1.4 };

// Renders one filing's sentiment cell from its map entry (undefined = not scored yet).
function SentimentCell({ form, entry }) {
  // Non-narrative forms (ownership forms, exhibits) and not-yet-scored filings show a dash;
  // "…" is reserved for a filing actively being scored so it doesn't imply false progress.
  if (!isNarrative(form) || !entry) return <span style={mutedTextStyle}>—</span>;
  if (entry.status === 'loading') return <span style={mutedTextStyle}>…</span>;
  if (entry.status === 'error') return <span style={mutedTextStyle}>n/a</span>;

  const { score, positive, negative, uncertainty } = entry.data ?? {};
  // Degrade one cell rather than crashing the table if a row's payload is malformed
  // (Number.isFinite also rejects NaN/Infinity, not just non-numbers).
  if (!Number.isFinite(score)) return <span style={mutedTextStyle}>n/a</span>;

  const label = score >= SENTIMENT_THRESHOLD ? 'Positive' : score <= -SENTIMENT_THRESHOLD ? 'Negative' : 'Neutral';
  const color = score >= SENTIMENT_THRESHOLD ? COLORS.up : score <= -SENTIMENT_THRESHOLD ? COLORS.down : COLORS.textMuted;
  // Colon-count form avoids singular/plural agreement (e.g. "1 uncertainty words").
  const detail = `${label} ${score.toFixed(2)} — positive: ${positive}, negative: ${negative}, uncertainty: ${uncertainty}`;
  return (
    <span style={{ color, whiteSpace: 'nowrap' }} title={detail} aria-label={detail}>
      {label} {score.toFixed(2)}
    </span>
  );
}

// Recent SEC filings panel: a form-type filter, a "Score all" control that fills in the
// remaining sentiment badges in the background, and a list linking out to each document.
// Sentiment data is owned by App (useFilingSentiments) and passed in; this stays presentational.
function Filings({
  filings,
  loading,
  error,
  sentiments = {},
  onScoreAll,
  scoringAll = false,
  remainingCount = 0,
}) {
  const [form, setForm] = useState(ALL);

  const items = useMemo(
    () => (Array.isArray(filings?.filings) ? filings.filings : []),
    [filings],
  );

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

  const canScoreAll = remainingCount > 0 && !scoringAll;

  return (
    <div style={panelStyle}>
      <div style={headerRowStyle}>
        <h2 style={headingStyle}>SEC filings</h2>
        {items.length > 0 && (
          <div style={controlsStyle}>
            <span role="status" aria-live="polite" style={srOnlyStyle}>
              {scoringAll ? 'Scoring filing sentiment…' : ''}
            </span>
            {onScoreAll && (remainingCount > 0 || scoringAll) && (
              <button
                type="button"
                style={canScoreAll ? buttonStyle : buttonDisabledStyle}
                onClick={onScoreAll}
                disabled={!canScoreAll}
              >
                {scoringAll ? 'Scoring…' : `Score all (${remainingCount})`}
              </button>
            )}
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
          </div>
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
                <th style={thStyle}>Sentiment</th>
                <th style={thStyle}>Document</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((filing, i) => (
                <tr key={`${filing.url}-${i}`} style={tableRowBorder}>
                  <td style={tdStyle}>{filing.form}</td>
                  <td style={tdStyle}>{filing.filed_date}</td>
                  <td style={tdStyle}>
                    <SentimentCell form={filing.form} entry={sentiments[filing.accession]} />
                  </td>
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
          <p style={noteStyle}>
            Sentiment is a Loughran–McDonald score from −1 (negative) to +1 (positive);
            near 0 is neutral. It counts positive vs. negative words in the filing text —
            hover a badge for the word counts.
          </p>
        </div>
      )}
    </div>
  );
}

export default Filings;
