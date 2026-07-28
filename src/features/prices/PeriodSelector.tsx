import { cn } from '@/lib/utils'
import { PERIODS, type Period } from './api'

// A native <select> rather than the shadcn/Radix one: it's a single-purpose filter, and
// the native control gets platform pickers on mobile and full keyboard support for free
// (mirrors the same choice in Filings.tsx's form-type filter).
const selectClasses = cn(
  'rounded-md border border-input bg-background px-2 py-1 text-sm',
  'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
)

interface PeriodSelectorProps {
  period: Period
  onSelect: (period: Period) => void
  disabled?: boolean
}

// Chart range picker. A dropdown rather than a full button row (PERIODS mirrors the
// backend `main.Period` enum) keeps it compact next to PriceHistory's title, since range
// is switched often but doesn't need every option visible at once the way chart type does.
function PeriodSelector({ period, onSelect, disabled }: PeriodSelectorProps) {
  return (
    <label className="text-sm text-muted-foreground">
      Range:{' '}
      <select
        className={selectClasses}
        value={period}
        disabled={disabled}
        onChange={(e) => onSelect(e.target.value as Period)}
        aria-label="Chart range"
      >
        {PERIODS.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  )
}

export default PeriodSelector
