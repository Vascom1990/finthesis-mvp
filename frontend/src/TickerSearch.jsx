import { useState } from 'react';
import { COLORS } from './theme';

const formStyle = { display: 'flex', gap: '8px', marginBottom: '16px' };
const inputStyle = {
  padding: '8px 12px',
  fontSize: '16px',
  borderRadius: '6px',
  border: `1px solid ${COLORS.border}`,
  backgroundColor: COLORS.surface,
  color: COLORS.text,
  textTransform: 'uppercase',
};
const buttonStyle = {
  padding: '8px 16px',
  fontSize: '16px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: COLORS.accent,
  color: COLORS.textOnAccent,
  cursor: 'pointer',
};
const validationStyle = { color: COLORS.error, margin: '0 0 16px' };
// Visually hidden but available to screen readers.
const srOnlyStyle = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};

// Controlled ticker input + Load button. Calls onSubmit(ticker) with a trimmed,
// upper-cased symbol. Empty input is validated here and never triggers onSubmit.
function TickerSearch({ defaultTicker, loading, onSubmit }) {
  const [inputValue, setInputValue] = useState(defaultTicker);
  const [validationError, setValidationError] = useState(null);

  function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;
    const ticker = inputValue.trim().toUpperCase();
    if (!ticker) {
      setValidationError('Please enter a ticker symbol (e.g. AAPL).');
      return;
    }
    setValidationError(null);
    onSubmit(ticker);
  }

  return (
    <>
      <form style={formStyle} onSubmit={handleSubmit}>
        <label htmlFor="ticker" style={srOnlyStyle}>
          Ticker symbol
        </label>
        <input
          id="ticker"
          style={inputStyle}
          value={inputValue}
          onChange={event => setInputValue(event.target.value)}
          placeholder="Enter a ticker (e.g. AAPL)"
          autoComplete="off"
          disabled={loading}
        />
        <button type="submit" style={buttonStyle} disabled={loading}>
          {loading ? 'Loading…' : 'Load'}
        </button>
      </form>

      {validationError && <p style={validationStyle}>{validationError}</p>}
    </>
  );
}

export default TickerSearch;
