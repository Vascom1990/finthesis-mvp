// The dashboard component itself — split out of index.tsx (tasks.md T22 / spec.md FE-01)
// so the route file only exports `Route`. TanStack Router warns when a route file exports
// anything else: that extra export pulls the whole module into the main bundle instead of
// letting it code-split. The "-" prefix keeps the router's file-based generator from
// treating this as a route of its own.
import { useState } from 'react'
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

// Ticker + range the app loads on first render; both are user-selectable.
const DEFAULT_TICKER = 'AAPL'
const DEFAULT_PERIOD: Period = '1M'

// Composes the page: owns the selected ticker and hands it to each feature. Every
// section renders its own loading and error states, so there is none of that here.
export function Home() {
  const { ticker, period, history, loading, error, load, selectPeriod } = useStockHistory(
    DEFAULT_PERIOD,
    DEFAULT_TICKER,
  )
  const { overview, loading: overviewLoading, error: overviewError } = useOverview(ticker)
  const {
    statements,
    loading: statementsLoading,
    error: statementsError,
  } = useStatements(ticker)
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
  const { news, loading: newsLoading, error: newsError } = useNews(ticker)

  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col items-center px-4 py-8">
      <h1 className="mb-6 text-3xl font-bold">Finthesis MVP 📈</h1>

      <TickerSearch defaultTicker={DEFAULT_TICKER} loading={loading} onSubmit={load} />

      <Overview overview={overview} loading={overviewLoading} error={overviewError} />

      <Statements statements={statements} loading={statementsLoading} error={statementsError} />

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
        formFilter={filingsForm}
        onFormFilterChange={setFilingsForm}
        sentiments={sentiments}
        onScoreAll={scoreAll}
        scoringAll={scoringAll}
        remainingCount={sentimentRemaining}
      />

      <News news={news} loading={newsLoading} error={newsError} />

      <PriceHistory
        ticker={ticker}
        period={period}
        history={history}
        loading={loading}
        error={error}
        onSelectPeriod={selectPeriod}
      />
    </div>
  )
}
