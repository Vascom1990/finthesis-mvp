// The dashboard component itself — split out of index.tsx (tasks.md T22 / spec.md FE-01)
// so the route file only exports `Route`. TanStack Router warns when a route file exports
// anything else: that extra export pulls the whole module into the main bundle instead of
// letting it code-split. The "-" prefix keeps the router's file-based generator from
// treating this as a route of its own.
import { useEffect, useState } from 'react'
import { ThemeToggle } from '@/components/ThemeToggle'
import { WatchlistSidebar } from '@/features/watchlist/WatchlistSidebar'
import { WatchlistToggle } from '@/features/watchlist/WatchlistToggle'
import { useWatchlist, type Watchlist } from '@/features/watchlist/useWatchlist'
import { useStockHistory } from '@/features/prices/useStockHistory'
import { useOverview } from '@/features/overview/useOverview'
import { useStatements } from '@/features/statements/useStatements'
import { useDividends } from '@/features/dividends/useDividends'
import { useFilings } from '@/features/filings/useFilings'
import { useFilingSentiments } from '@/features/filings/useFilingSentiments'
import { useNews } from '@/features/news/useNews'
import TickerSearch from '@/features/search/TickerSearch'
import PriceHistory from '@/features/prices/PriceHistory'
import Overview from '@/features/overview/Overview'
import Statements from '@/features/statements/Statements'
import Dividends from '@/features/dividends/Dividends'
import Filings from '@/features/filings/Filings'
import News from '@/features/news/News'
import type { Period } from '@/features/prices/api'
import type { NewsQuery } from '@/features/news/api'

// Ticker + range the app loads on first render; both are user-selectable.
const DEFAULT_TICKER = 'AAPL'
const DEFAULT_PERIOD: Period = '1M'

// Composes the page: owns the selected ticker and hands it to each feature. Every
// section renders its own loading and error states, so there is none of that here.
//
// The active ticker resolves from the watchlist (design.md A1): it starts unresolved
// rather than seeded with AAPL, so a watchlist whose first symbol isn't AAPL never
// fetches AAPL first and flashes it. `Dashboard` renders only once it resolves, which is
// why the panels live there — every feature hook then receives a real symbol and none of
// them needs a null case.
export function Home() {
  // The user's explicit choice (sidebar row or search). Null until they pick one, so the
  // watchlist default below applies only while they haven't.
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null)
  // Owned here, not in the sidebar: the default-ticker resolver below and the search's
  // add-shortcut both read and mutate the same list, so one instance means one GET and
  // one source of truth.
  const watchlist = useWatchlist()
  const { symbols, loaded } = watchlist

  // Derived, not stored: computing this during render (instead of setting state from an
  // effect once `loaded` flips) keeps the one-shot resolver from needing an effect at all
  // — the same reason the data hooks here derive `loading` rather than setting it.
  const activeTicker = selectedTicker ?? (loaded ? (symbols[0] ?? DEFAULT_TICKER) : null)

  return (
    <div className="flex min-h-screen flex-col items-center bg-background px-4 py-8 text-foreground">
      <div className="mb-6 flex w-full max-w-panel items-center justify-between lg:max-w-grid">
        <h1 className="text-3xl font-bold">Finthesis MVP 📈</h1>
        <ThemeToggle />
      </div>

      {/* Sidebar beside the dashboard from `lg` up, stacked above it on narrow screens. */}
      <div className="flex w-full max-w-panel flex-col gap-4 lg:max-w-grid lg:flex-row lg:items-start">
        <aside className="w-full lg:w-56 lg:shrink-0">
          <WatchlistSidebar
            watchlist={watchlist}
            activeTicker={activeTicker}
            onSelect={setSelectedTicker}
          />
        </aside>

        <main className="flex w-full min-w-0 flex-col items-center">
          {activeTicker === null ? (
            <p className="text-sm text-muted-foreground">Loading watchlist…</p>
          ) : (
            <Dashboard
              ticker={activeTicker}
              onSelectTicker={setSelectedTicker}
              watchlist={watchlist}
            />
          )}
        </main>
      </div>
    </div>
  )
}

interface DashboardProps {
  /** Always resolved — Home renders this only once the active ticker is known. */
  ticker: string
  onSelectTicker: (symbol: string) => void
  watchlist: Watchlist
}

function Dashboard({ ticker: activeTicker, onSelectTicker, watchlist }: DashboardProps) {
  const { ticker, period, history, loading, error, load, selectPeriod } = useStockHistory(
    DEFAULT_PERIOD,
    activeTicker,
  )

  // useStockHistory seeds its ticker once and then owns it (its `load` also drives the
  // retry nonce), so selecting a different symbol upstream has to be pushed into it.
  // The guard makes this a no-op on every other render, and it settles in one.
  useEffect(() => {
    if (ticker !== activeTicker) load(activeTicker)
  }, [ticker, activeTicker, load])

  // The search's onSubmit must always call `load` (not just report the selection
  // upstream): `onSelectTicker` is a plain setState, and React bails out of setting
  // identical string state, so resubmitting the symbol already on screen — e.g. to retry
  // after a transient failure — would otherwise silently do nothing (finding 88-3).
  function handleSearchSubmit(symbol: string) {
    onSelectTicker(symbol)
    load(symbol)
  }

  const { overview, loading: overviewLoading, error: overviewError } = useOverview(ticker)
  const { statements, loading: statementsLoading, error: statementsError } = useStatements(ticker)
  const { dividends, loading: dividendsLoading, error: dividendsError } = useDividends(ticker)
  // Server-side filings filter (comma-separated form types; '' = all). Driven by the
  // Filings panel's form selector so it can reliably reach report forms across the whole
  // recent window, not just the newest handful.
  const [filingsForm, setFilingsForm] = useState('')
  const { filings, loading: filingsLoading, error: filingsError } = useFilings(ticker, filingsForm)
  // Keyed off the *response's* symbol, not the typed ticker, so scoring only starts once
  // the filings it scores are on screen.
  const {
    sentiments,
    scoreAll,
    scoringAll,
    remaining: sentimentRemaining,
  } = useFilingSentiments(filings?.symbol, filings)
  // Browsing query for the news panel ({} = the server's cached default feed). Lifted here
  // for the same reason as the filings filter: it drives the fetch, so it belongs with the
  // hook call rather than inside the panel.
  const [newsQuery, setNewsQuery] = useState<NewsQuery>({})
  const { news, loading: newsLoading, error: newsError } = useNews(ticker, newsQuery)

  return (
    <>
      {/* Loads any symbol, whether or not it's tracked — deliberately distinct from the
          sidebar's add control, which manages the list (design.md "Add control"). The
          loaded symbol becomes the active one, so the sidebar marks it when tracked. */}
      <div className="flex w-full max-w-panel items-center justify-center gap-2">
        {/* Keyed on the active ticker so selecting a different symbol in the sidebar
            remounts the (otherwise uncontrolled) search input with the new value —
            TickerSearch only reads `defaultTicker` once, as its useState seed
            (finding 88-4). */}
        <TickerSearch
          key={activeTicker}
          defaultTicker={activeTicker}
          loading={loading}
          onSubmit={handleSearchSubmit}
        />
        <WatchlistToggle watchlist={watchlist} symbol={activeTicker} />
      </div>

      {/* CSS multi-column (`columns-2`), not grid: a 2-col grid pads every row to its
          tallest cell, leaving large gaps under short panels. Columns pack by actual
          height instead — but the browser rebalances that packing whenever any panel's
          height changes, which can move a *later* panel to the other column. Statements is
          the one panel whose height changes at runtime (switching its Income/Balance/Cash
          Flow or Annual/Quarterly tabs), so it's ordered last here: nothing in the flow
          comes after it, so its resizing can no longer shift any other panel's column.
          Single column on narrow screens; each panel keeps its own max-w-panel cap. */}
      {/* mb-4: each panel's own mb-4 spaces it from its next column-mate, but doesn't
          reliably add a trailing gap after the container itself in a `columns` layout —
          without it, the taller column's last panel sits right up against PriceHistory. */}
      <div className="mb-4 w-full columns-1 lg:max-w-grid lg:columns-2 lg:gap-4">
        <Overview overview={overview} loading={overviewLoading} error={overviewError} />

        <Dividends
          dividends={dividends}
          loading={dividendsLoading}
          error={dividendsError}
          currency={overview?.currency}
        />

        <Filings
          filings={filings}
          loading={filingsLoading}
          error={filingsError}
          symbol={ticker}
          formFilter={filingsForm}
          onFormFilterChange={setFilingsForm}
          sentiments={sentiments}
          onScoreAll={scoreAll}
          scoringAll={scoringAll}
          remainingCount={sentimentRemaining}
        />

        <News
          news={news}
          loading={newsLoading}
          error={newsError}
          query={newsQuery}
          onQueryChange={setNewsQuery}
        />

        <Statements statements={statements} loading={statementsLoading} error={statementsError} />
      </div>

      <PriceHistory
        ticker={ticker}
        period={period}
        history={history}
        loading={loading}
        error={error}
        onSelectPeriod={selectPeriod}
      />
    </>
  )
}
