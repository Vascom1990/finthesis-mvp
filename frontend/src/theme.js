// Single source of truth for the palette so styles and the chart config can't drift.
export const COLORS = {
  page: '#1c2030',
  surface: '#131722',
  border: '#2b2b43',
  text: '#d1d4dc',
  textOnAccent: 'white',
  accent: '#2962FF',
  accentFill: 'rgba(41, 98, 255, 0.28)',
  error: '#ff4a4a',
  // Background of the highlighted/hovered autocomplete suggestion.
  optionActive: '#232838',
  textMuted: '#8a90a6',
  // Price movement.
  up: '#26a69a',
  down: '#ef5350',
};

// Shared card style for the stacked info panels (Overview, Statements, Dividends,
// Filings), so their framing can't drift as new panels are added.
export const panelStyle = {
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

// Shared text tones reused by every panel's loading/empty/error copy.
export const mutedTextStyle = { color: COLORS.textMuted };
export const errorTextStyle = { color: COLORS.error };

// Shared table primitives for the data panels (Statements, Dividends, Filings). Each
// panel still owns its own scroll container and column alignment; only the identical
// base tokens live here so they can't drift.
export const tableStyle = { borderCollapse: 'collapse', width: '100%', fontSize: '14px' };
export const tableRowBorder = { borderTop: `1px solid ${COLORS.border}` };

// Visually hidden, but read by assistive tech — used to give a data table an accessible
// name via a <caption>.
export const srOnlyStyle = {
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
