import { Button } from '@/components/ui/button'
import type { Watchlist } from './useWatchlist'

interface WatchlistToggleProps {
  watchlist: Watchlist
  /** The symbol the dashboard is currently showing. */
  symbol: string
}

/**
 * Star toggle beside the ticker search: tracks or untracks the symbol on screen, so a
 * symbol found through search doesn't have to be retyped into the sidebar's add form.
 *
 * Comparison is against the normalized symbol because the search accepts free text
 * (` aapl `) while the watchlist stores it uppercased — otherwise an already-tracked
 * symbol would render as untracked. The server normalizes what it persists.
 */
export function WatchlistToggle({ watchlist, symbol }: WatchlistToggleProps) {
  const normalized = symbol.trim().toUpperCase()
  const tracked = watchlist.symbols.includes(normalized)

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      // aria-pressed makes this a toggle to assistive tech, so the tracked state is
      // conveyed by more than the glyph swap.
      aria-pressed={tracked}
      aria-label={
        tracked ? `Remove ${normalized} from the watchlist` : `Add ${normalized} to the watchlist`
      }
      title={tracked ? 'Tracked — click to remove' : 'Add to watchlist'}
      className={tracked ? 'text-primary' : 'text-muted-foreground'}
      onClick={() => {
        // The sidebar renders any failure through the shared hook's `error`.
        void (tracked ? watchlist.remove(normalized) : watchlist.add(normalized)).catch(() => {})
      }}
    >
      <span aria-hidden="true" className="text-lg leading-none">
        {tracked ? '★' : '☆'}
      </span>
    </Button>
  )
}
