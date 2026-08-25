import { useState } from 'react'
import type { DateRange } from 'react-day-picker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { NewsQuery } from './api'

// Finnhub's free tier serves roughly a year of history, so anything earlier is not
// selectable. Mirrors NEWS_HISTORY_DAYS / NEWS_COUNT_CAP in server/newsQuery.ts — the
// server re-validates both, since a picker is an affordance, not a boundary.
const HISTORY_DAYS = 365
const COUNT_CAP = 200

interface NewsFiltersProps {
  query: NewsQuery
  onApply: (query: NewsQuery) => void
  onReset: () => void
}

/** Local midnight for `date`, so the calendar and the emitted string agree on the day. */
function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** `Date` → `YYYY-MM-DD` using local parts (not toISOString, which shifts the day). */
function toIsoDate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** `YYYY-MM-DD` → a local `Date`, or undefined if absent/unparseable. */
function fromIsoDate(value: string | undefined): Date | undefined {
  if (!value) return undefined
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return undefined
  return new Date(year, month - 1, day)
}

function formatRange(range: DateRange | undefined): string {
  if (!range?.from) return 'Any date'
  const from = range.from.toLocaleDateString()
  return range.to ? `${from} – ${range.to.toLocaleDateString()}` : `${from} – …`
}

/**
 * The news panel's browsing controls: a from–to range picker clamped to the provider's
 * history window, a count field, and Apply / Reset.
 *
 * Applying is deliberately an explicit action rather than live filtering. A custom query
 * is fetched live and never cached, so filtering on every keystroke would spend one
 * Finnhub free-tier call per character typed.
 *
 * Apply stays disabled while the range is half-selected: the endpoint rejects a lone
 * `from` or `to` with a 422, and the picker should never be able to produce a request the
 * server refuses.
 */
function NewsFilters({ query, onApply, onReset }: NewsFiltersProps) {
  const [range, setRange] = useState<DateRange | undefined>(() => {
    const from = fromIsoDate(query.from)
    return from ? { from, to: fromIsoDate(query.to) } : undefined
  })
  const [count, setCount] = useState(query.count?.toString() ?? '')

  const today = startOfDay(new Date())
  const earliest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - HISTORY_DAYS)

  const countTrimmed = count.trim()
  const countInvalid = countTrimmed !== '' && !/^\d+$/.test(countTrimmed)
  const countTooLow = /^\d+$/.test(countTrimmed) && Number(countTrimmed) < 1
  const countOverCap = /^\d+$/.test(countTrimmed) && Number(countTrimmed) > COUNT_CAP

  const halfRange = Boolean(range?.from) !== Boolean(range?.to)
  const canApply = !countInvalid && !countTooLow && !halfRange

  function apply() {
    if (!canApply) return
    onApply({
      from: range?.from ? toIsoDate(range.from) : undefined,
      to: range?.to ? toIsoDate(range.to) : undefined,
      count: countTrimmed === '' ? undefined : Number(countTrimmed),
    })
  }

  function reset() {
    setRange(undefined)
    setCount('')
    onReset()
  }

  return (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground" id="news-range-label">
          Date range
        </span>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" aria-labelledby="news-range-label">
              {formatRange(range)}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="range"
              selected={range}
              onSelect={setRange}
              defaultMonth={range?.from ?? today}
              disabled={{ before: earliest, after: today }}
              startMonth={earliest}
              endMonth={today}
              autoFocus
            />
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs text-muted-foreground" htmlFor="news-count">
          Count
        </label>
        <Input
          id="news-count"
          className="h-8 w-24"
          value={count}
          inputMode="numeric"
          placeholder={`≤ ${COUNT_CAP}`}
          aria-invalid={countInvalid || countTooLow}
          aria-describedby="news-count-hint"
          onChange={(event) => setCount(event.target.value)}
        />
      </div>

      <Button type="button" size="sm" disabled={!canApply} onClick={apply}>
        Apply
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={reset}>
        Reset
      </Button>

      <p className="w-full text-xs text-muted-foreground" id="news-count-hint" role="status">
        {countInvalid || countTooLow
          ? 'Count must be a positive whole number.'
          : halfRange
            ? 'Pick the end of the range to apply it.'
            : countOverCap
              ? `Counts above ${COUNT_CAP} are capped at ${COUNT_CAP}.`
              : 'Custom queries are fetched live, so they are not cached.'}
      </p>
    </div>
  )
}

export default NewsFilters
