import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import NewsFilters from './NewsFilters'

// A fixed clock so "today" and the 1-year edge are deterministic; the calendar renders
// whatever month contains `today`, and the disabled-day assertions depend on it.
const TODAY = new Date('2026-08-20T12:00:00')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(TODAY)
})

afterEach(() => {
  vi.useRealTimers()
})

function setup(props: Partial<React.ComponentProps<typeof NewsFilters>> = {}) {
  const onApply = vi.fn()
  const onReset = vi.fn()
  render(<NewsFilters query={{}} onApply={onApply} onReset={onReset} {...props} />)
  return { onApply, onReset }
}

function openCalendar() {
  fireEvent.click(screen.getByRole('button', { name: /date range/i }))
  return screen.getByRole('grid')
}

// Re-query the grid on every click: selecting a day re-renders the calendar, and a handle
// captured before the first click goes stale (silently finding nothing on the second).
function clickDay(dayOfMonth: number) {
  fireEvent.click(day(screen.getByRole('grid'), dayOfMonth))
}

function rangeTrigger() {
  return screen.getByRole('button', { name: /date range/i })
}

function typeCount(value: string) {
  fireEvent.change(screen.getByLabelText('Count'), { target: { value } })
}

// react-day-picker labels each day with its full date ("Thursday, August 21st, 2026"),
// so match on the day-of-month within August 2026 rather than on the bare number.
function day(grid: HTMLElement, dayOfMonth: number) {
  return within(grid).getByRole('button', {
    name: new RegExp(`August ${dayOfMonth}(st|nd|rd|th), 2026`),
  })
}

describe('NewsFilters — date range (NEWS-11)', () => {
  it('disables days after today', () => {
    setup()
    const grid = openCalendar()

    // 20 Aug 2026 is "today"; the 21st is in the same rendered month and must be dead.
    expect(day(grid, 21)).toBeDisabled()
  })

  it('leaves today itself selectable', () => {
    setup()
    const grid = openCalendar()

    expect(day(grid, 20)).not.toBeDisabled()
  })

  it('shows the applied range on the trigger without shifting the day', () => {
    setup({ query: { from: '2026-03-01', to: '2026-03-31' } })

    // Guards the toISOString bug: parsing "2026-03-01" as UTC then rendering it in a
    // negative-offset timezone would show February 28.
    const trigger = screen.getByRole('button', { name: /date range/i })
    expect(trigger.textContent).toContain(new Date(2026, 2, 1).toLocaleDateString())
    expect(trigger.textContent).toContain(new Date(2026, 2, 31).toLocaleDateString())
  })
})

describe('NewsFilters — count (NEWS-14)', () => {
  it('blocks Apply on a non-numeric count', () => {
    const { onApply } = setup()

    typeCount('twenty')

    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(/positive whole number/i)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('blocks Apply on a count below 1', () => {
    setup()

    typeCount('0')

    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  })

  it('allows an over-cap count but warns that it will be capped', () => {
    const { onApply } = setup()

    typeCount('9999')

    expect(screen.getByRole('status')).toHaveTextContent(/capped at 200/i)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onApply).toHaveBeenCalledWith({ from: undefined, to: undefined, count: 9999 })
  })

  it('emits a valid count on Apply', () => {
    const { onApply } = setup()

    typeCount('50')
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(onApply).toHaveBeenCalledWith({ from: undefined, to: undefined, count: 50 })
  })
})

describe('NewsFilters — apply semantics', () => {
  it('does not emit while typing — only Apply emits', () => {
    const { onApply } = setup()

    typeCount('50')

    // Custom queries are uncached live provider calls; fetch-on-type would spend one
    // free-tier call per keystroke.
    expect(onApply).not.toHaveBeenCalled()
  })

  it('treats a single click as a one-day range', () => {
    const { onApply } = setup()
    openCalendar()

    clickDay(10)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    // react-day-picker fills both ends on the first click, so one click is a valid
    // (single-day) query rather than a half-finished one.
    expect(onApply).toHaveBeenCalledWith({
      from: '2026-08-10',
      to: '2026-08-10',
      count: undefined,
    })
  })

  it('extends the range on a second click', () => {
    const { onApply } = setup()
    openCalendar()

    clickDay(10)
    clickDay(12)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(onApply).toHaveBeenCalledWith({
      from: '2026-08-10',
      to: '2026-08-12',
      count: undefined,
    })
  })

  it('blocks Apply on a half range arriving from props', () => {
    // Unreachable through the picker, but a caller (or restored URL state) can hand in a
    // lone `from`; the endpoint 422s that, so Apply must refuse to send it.
    setup({ query: { from: '2026-03-01' } })

    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(/end of the range/i)
    expect(rangeTrigger()).toHaveTextContent('…')
  })

  it('clears both controls and notifies on Reset', () => {
    const { onReset } = setup({ query: { from: '2026-03-01', to: '2026-03-31', count: 50 } })

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))

    expect(onReset).toHaveBeenCalled()
    expect(screen.getByLabelText('Count')).toHaveValue('')
    expect(rangeTrigger()).toHaveTextContent('Any date')
  })
})
