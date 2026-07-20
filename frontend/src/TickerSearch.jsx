import { useState } from 'react';
import { COLORS } from './theme';
import { useSymbolSearch } from './useSymbolSearch';

const formStyle = { display: 'flex', gap: '8px', marginBottom: '16px' };
const comboStyle = { position: 'relative', flex: 1 };
const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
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
const listboxStyle = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  left: 0,
  right: 0,
  zIndex: 10,
  margin: 0,
  padding: '4px 0',
  listStyle: 'none',
  maxHeight: '260px',
  overflowY: 'auto',
  backgroundColor: COLORS.surface,
  border: `1px solid ${COLORS.border}`,
  borderRadius: '6px',
  textAlign: 'left',
};
const optionStyle = {
  display: 'flex',
  alignItems: 'baseline',
  gap: '8px',
  padding: '8px 12px',
  cursor: 'pointer',
};
const optionActiveStyle = { ...optionStyle, backgroundColor: COLORS.optionActive };
const symbolStyle = { fontWeight: 'bold', color: COLORS.text };
const nameStyle = {
  flex: 1,
  color: COLORS.textMuted,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};
const exchangeStyle = { color: COLORS.textMuted, fontSize: '12px' };
const statusStyle = { padding: '8px 12px', color: COLORS.textMuted };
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

// Controlled ticker input + Load button with a debounced autocomplete dropdown.
// Calls onSubmit(symbol) with a trimmed, upper-cased symbol on submit or selection.
// Empty input is validated here and never triggers onSubmit.
function TickerSearch({ defaultTicker, loading, onSubmit }) {
  const [inputValue, setInputValue] = useState(defaultTicker);
  const [validationError, setValidationError] = useState(null);
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const { suggestions, loading: searching } = useSymbolSearch(inputValue);
  const showDropdown = open && inputValue.trim().length > 0 && (searching || suggestions.length > 0);
  const activeIndex = highlightedIndex < suggestions.length ? highlightedIndex : -1;

  function submit(rawTicker) {
    const ticker = rawTicker.trim().toUpperCase();
    if (!ticker) {
      setValidationError('Please enter a ticker symbol (e.g. AAPL).');
      return;
    }
    setValidationError(null);
    onSubmit(ticker);
  }

  function selectSuggestion(match) {
    setInputValue(match.symbol);
    setOpen(false);
    setHighlightedIndex(-1);
    submit(match.symbol);
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;
    setOpen(false);
    submit(inputValue);
  }

  function handleChange(event) {
    setInputValue(event.target.value);
    setOpen(true);
    setHighlightedIndex(-1);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    if (!open || suggestions.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex(index => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex(index => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      // Choose the highlighted suggestion instead of submitting the raw text.
      event.preventDefault();
      selectSuggestion(suggestions[activeIndex]);
    }
  }

  return (
    <>
      <form style={formStyle} onSubmit={handleSubmit}>
        <label htmlFor="ticker" style={srOnlyStyle}>
          Ticker symbol
        </label>
        <div style={comboStyle}>
          <input
            id="ticker"
            style={inputStyle}
            value={inputValue}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            placeholder="Enter a ticker (e.g. AAPL)"
            autoComplete="off"
            disabled={loading}
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls="ticker-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? `ticker-option-${activeIndex}` : undefined}
          />
          {showDropdown && (
            <ul id="ticker-listbox" role="listbox" style={listboxStyle}>
              {suggestions.length === 0 && searching ? (
                <li style={statusStyle}>Searching…</li>
              ) : (
                suggestions.map((match, index) => (
                  <li
                    key={`${match.symbol}-${index}`}
                    id={`ticker-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    style={index === activeIndex ? optionActiveStyle : optionStyle}
                    // Keep focus on the input so onBlur doesn't fire before the click.
                    onMouseDown={event => event.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => selectSuggestion(match)}
                  >
                    <span style={symbolStyle}>{match.symbol}</span>
                    <span style={nameStyle}>{match.name}</span>
                    {match.exchange && <span style={exchangeStyle}>{match.exchange}</span>}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <button type="submit" style={buttonStyle} disabled={loading}>
          {loading ? 'Loading…' : 'Load'}
        </button>
      </form>

      {validationError && <p style={validationStyle}>{validationError}</p>}
    </>
  );
}

export default TickerSearch;
