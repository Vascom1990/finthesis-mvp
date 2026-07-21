import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import PriceChart from './PriceChart'
import type { HistoryPoint } from '@/lib/types'

const history: HistoryPoint[] = [
  { time: '2024-01-01', value: 180.0 },
  { time: '2024-01-02', value: 183.5 },
  { time: '2024-01-03', value: 181.25 },
  { time: '2024-01-04', value: 188.4 },
]

describe('PriceChart', () => {
  it('renders the price series as an area', () => {
    const { container } = render(<PriceChart history={history} />)

    // Recharts draws the filled band and its outline as separate paths; both must be
    // present, otherwise the chart mounted but plotted nothing.
    expect(container.querySelector('.recharts-area-area')).not.toBeNull()
    expect(container.querySelector('.recharts-area-curve')).not.toBeNull()
  })

  it('labels the y-axis with prices from the data', () => {
    const { container } = render(<PriceChart history={history} />)

    // Recharts renders tick labels in a group alongside the axis, not inside it.
    const ticks = [
      ...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value'),
    ]
      .map(node => node.textContent)
      .filter((text): text is string => Boolean(text))

    expect(ticks.length).toBeGreaterThan(0)
    // Prices are formatted to two decimals, and the axis frames the actual range
    // rather than being anchored at zero.
    expect(ticks.every(text => /^\d+\.\d{2}$/.test(text))).toBe(true)
    expect(Math.min(...ticks.map(Number))).toBeGreaterThan(0)
  })

  it('renders without crashing when the history is empty', () => {
    const { container } = render(<PriceChart history={[]} />)
    expect(container.querySelector('.recharts-surface')).not.toBeNull()
  })
})
