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

// Shared card style for the stacked info panels (Overview, Statements, Dividends),
// so their framing can't drift as new panels are added.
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
