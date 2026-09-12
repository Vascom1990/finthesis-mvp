import { useState, type FormEvent } from 'react'
import { Panel } from '@/components/Panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toErrorMessage } from '@/lib/http'
import { cn } from '@/lib/utils'
import type { Watchlist } from './useWatchlist'

interface WatchlistSidebarProps {
  /**
   * The watchlist, owned by the dashboard rather than by this component: the active
   * ticker resolves from the same list, and the search's add-shortcut mutates it, so one
   * shared instance means one GET and one source of truth.
   */
  watchlist: Watchlist
  /** The symbol the dashboard is currently showing, or `null` before it resolves. */
  activeTicker: string | null
  onSelect: (symbol: string) => void
}

/**
 * The tracked-symbol sidebar: lists the watchlist, adds and removes symbols, and reports
 * the selected one to the dashboard.
 *
 * Symbols are free text — the server normalizes (trim + uppercase), dedupes and validates
 * them, so this only rejects a blank submit locally. A failed *load* takes over the panel
 * (the dashboard still works, falling back to AAPL); a failed *add* renders inline so the
 * existing list stays usable.
 */
export function WatchlistSidebar({ watchlist, activeTicker, onSelect }: WatchlistSidebarProps) {
  const { symbols, loading, loadError, add, remove } = watchlist
  const [draft, setDraft] = useState('')
  const [addError, setAddError] = useState<string | null>(null)

  async function handleAdd(event: FormEvent) {
    event.preventDefault()
    if (draft.trim() === '') return

    setAddError(null)
    try {
      await add(draft)
      // Cleared only on success, so a rejected symbol stays available to correct.
      setDraft('')
    } catch (err: unknown) {
      setAddError(toErrorMessage(err))
    }
  }

  if (loading || loadError) {
    return <Panel loading={loading && 'Loading watchlist…'} error={loadError} />
  }

  return (
    <Panel>
      <h2 className="mb-3 text-base font-semibold">Watchlist</h2>

      <form className="mb-3 flex gap-2" onSubmit={handleAdd}>
        <Input
          aria-label="Add a symbol"
          placeholder="Add symbol"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit">Add</Button>
      </form>

      {addError && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {addError}
        </p>
      )}

      {symbols.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No symbols tracked yet — add one to get started.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {symbols.map((symbol) => (
            <li key={symbol} className="flex items-center gap-2 py-1">
              <button
                type="button"
                // aria-current marks the row the dashboard is showing, so the active
                // symbol is conveyed by more than colour alone.
                aria-current={symbol === activeTicker ? 'true' : undefined}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-left text-sm hover:bg-accent',
                  symbol === activeTicker && 'bg-accent font-semibold',
                )}
                onClick={() => onSelect(symbol)}
              >
                {symbol}
              </button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove ${symbol}`}
                onClick={() => {
                  // The hook surfaces the failure through `error`; nothing to do here.
                  void remove(symbol).catch(() => {})
                }}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
