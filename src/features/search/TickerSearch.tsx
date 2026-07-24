import { useState, type FormEvent, type KeyboardEvent, type ChangeEvent } from 'react';
import { useSymbolSearch } from './useSymbolSearch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { SymbolSuggestion } from './api';

interface TickerSearchProps {
  defaultTicker: string;
  loading: boolean;
  onSubmit: (symbol: string) => void;
}

// Controlled ticker input + Load button with a debounced autocomplete dropdown.
// Calls onSubmit(symbol) with a trimmed, upper-cased symbol on submit or selection.
// Empty input is validated here and never triggers onSubmit.
//
// The listbox is hand-rolled rather than a shadcn Combobox (Command + Popover): this is
// an *inline autocomplete* over async results, where the input stays the source of truth
// and free text is submittable even with no match. cmdk assumes a closed set of options
// it filters locally, which is the wrong model here.
function TickerSearch({ defaultTicker, loading, onSubmit }: TickerSearchProps) {
  const [inputValue, setInputValue] = useState(defaultTicker);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  // Tracks whether the user has typed since the field last held a committed value, so the
  // debounced search only ever runs for what the user is actively typing — never for the
  // currently-loaded ticker just sitting in the field. Without this, useSymbolSearch fires
  // a real background search for `defaultTicker` on mount, and a stale suggestion for it
  // can flash in the dropdown the instant the field is focused, before the user's own
  // query has resolved.
  const [dirty, setDirty] = useState(false);

  const { suggestions, loading: searching } = useSymbolSearch(dirty ? inputValue : '');
  const showDropdown =
    open && inputValue.trim().length > 0 && (searching || suggestions.length > 0);
  const activeIndex = highlightedIndex < suggestions.length ? highlightedIndex : -1;

  function submit(rawTicker: string) {
    const ticker = rawTicker.trim().toUpperCase();
    if (!ticker) {
      setValidationError('Please enter a ticker symbol (e.g. AAPL).');
      return;
    }
    setValidationError(null);
    onSubmit(ticker);
  }

  function selectSuggestion(match: SymbolSuggestion) {
    setInputValue(match.symbol);
    setDirty(false);
    setOpen(false);
    setHighlightedIndex(-1);
    submit(match.symbol);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setOpen(false);
    submit(inputValue);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setInputValue(event.target.value);
    setDirty(true);
    setOpen(true);
    setHighlightedIndex(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
      <form className="mb-4 flex w-full max-w-panel gap-2" onSubmit={handleSubmit}>
        <label htmlFor="ticker" className="sr-only">
          Ticker symbol
        </label>
        <div className="relative flex-1">
          <Input
            id="ticker"
            className="uppercase"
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
            aria-activedescendant={
              activeIndex >= 0 ? `ticker-option-${activeIndex}` : undefined
            }
          />
          {showDropdown && (
            <ul
              id="ticker-listbox"
              role="listbox"
              className="bg-popover text-popover-foreground absolute top-[calc(100%+4px)] right-0 left-0 z-10 max-h-65 overflow-y-auto rounded-md border py-1 text-left shadow-md"
            >
              {suggestions.length === 0 && searching ? (
                <li className="text-muted-foreground px-3 py-2 text-sm">Searching…</li>
              ) : (
                suggestions.map((match, index) => (
                  <li
                    key={`${match.symbol}-${index}`}
                    id={`ticker-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={cn(
                      'flex cursor-pointer items-baseline gap-2 px-3 py-2 text-sm',
                      index === activeIndex && 'bg-accent text-accent-foreground',
                    )}
                    // Keep focus on the input so onBlur doesn't fire before the click.
                    onMouseDown={event => event.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => selectSuggestion(match)}
                  >
                    <span className="font-bold">{match.symbol}</span>
                    <span className="text-muted-foreground flex-1 truncate">{match.name}</span>
                    {match.exchange && (
                      <span className="text-muted-foreground text-xs">{match.exchange}</span>
                    )}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? 'Loading…' : 'Load'}
        </Button>
      </form>

      {validationError && (
        <p className="text-destructive mb-4 text-sm">{validationError}</p>
      )}
    </>
  );
}

export default TickerSearch;
