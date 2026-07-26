import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import DividendsChart from './DividendsChart'
import type { DividendEvent } from './api'

const bars: DividendEvent[] = [
  { ex_date: '2024-02-09', amount: 0.24 },
  { ex_date: '2024-05-10', amount: 0.25 },
  { ex_date: '2024-08-12', amount: 0.25 },
]

describe('DividendsChart', () => {
  it('draws one bar per dividend', () => {
    const { container } = render(<DividendsChart bars={bars} />)

    // Recharts renders each bar as a path inside the bar layer; a mounted-but-empty
    // chart would still have the surface, so count the marks themselves.
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(bars.length)
  })

  it('exposes the chart to assistive tech as a labelled image', () => {
    render(<DividendsChart bars={bars} />)

    // The bars carry no text, so the label is the only description a screen reader gets.
    expect(screen.getByRole('img', { name: /recent dividend amounts/i })).toBeInTheDocument()
  })

  it('renders without crashing when there are no dividends', () => {
    const { container } = render(<DividendsChart bars={[]} />)

    expect(container.querySelector('.recharts-surface')).not.toBeNull()
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(0)
  })
})
