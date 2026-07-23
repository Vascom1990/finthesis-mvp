import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PriceChart from './PriceChart'
import { candleGeometry } from './candle'
import { makeCandle } from './fixtures'
import type { HistoryPoint } from './api'

const history: HistoryPoint[] = [
  makeCandle('2024-01-01', 180, { open: 178, high: 182, low: 177, close: 180 }),
  makeCandle('2024-01-02', 183.5, { open: 180, high: 184, low: 179.5, close: 183.5 }),
  makeCandle('2024-01-03', 181.25, { open: 183.5, high: 184, low: 180, close: 181.25 }),
  makeCandle('2024-01-04', 188.4, { open: 181.25, high: 189, low: 181, close: 188.4 }),
]

// The pixel box Recharts hands the shape for a [low, high] range: 100px tall, top at y=10.
const box = { y: 10, height: 100 }

describe('candleGeometry', () => {
  it('maps open and close into the [low, high] pixel box', () => {
    // low=100 high=200 over 100px => 1px per unit, measured down from the high.
    const body = candleGeometry(box, { open: 120, high: 200, low: 100, close: 180 })

    // close=180 is 20 units below the high => 20px down from the box top.
    expect(body.top).toBe(30)
    // open=120 to close=180 is 60 units => 60px tall.
    expect(body.height).toBe(60)
  })

  it('keeps the body inside the box it was given', () => {
    const body = candleGeometry(box, { open: 100, high: 200, low: 100, close: 200 })

    expect(body.top).toBeGreaterThanOrEqual(box.y)
    expect(body.top + body.height).toBeLessThanOrEqual(box.y + box.height)
  })

  it('reports direction from open vs close', () => {
    expect(candleGeometry(box, { open: 100, high: 120, low: 90, close: 110 }).rising).toBe(true)
    expect(candleGeometry(box, { open: 110, high: 120, low: 90, close: 100 }).rising).toBe(false)
  })

  it('gives a doji a visible body rather than a zero-height rect', () => {
    const body = candleGeometry(box, { open: 150, high: 200, low: 100, close: 150 })

    expect(body.height).toBe(1)
  })

  it('does not divide by zero when high equals low', () => {
    const body = candleGeometry(box, { open: 100, high: 100, low: 100, close: 100 })

    expect(Number.isNaN(body.top)).toBe(false)
    expect(Number.isNaN(body.height)).toBe(false)
  })
})

describe('PriceChart', () => {
  it('draws one candle per history point', () => {
    const { container } = render(<PriceChart history={history} />)

    expect(container.querySelectorAll('g.candle')).toHaveLength(history.length)
  })

  it('labels the y-axis with prices from the data', () => {
    const { container } = render(<PriceChart history={history} />)

    const ticks = [
      ...container.querySelectorAll(
        '.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value',
      ),
    ]
      .map(node => node.textContent)
      .filter((text): text is string => Boolean(text))

    expect(ticks.length).toBeGreaterThan(0)
    // Prices are formatted to two decimals, and the axis frames the actual range
    // rather than being anchored at zero.
    expect(ticks.every(text => /^\d+\.\d{2}$/.test(text))).toBe(true)
    expect(Math.min(...ticks.map(Number))).toBeGreaterThan(0)
  })

  it('renders a brush so the range can be narrowed', () => {
    const { container } = render(<PriceChart history={history} />)

    expect(container.querySelector('.recharts-brush')).not.toBeNull()
  })

  it('renders without crashing when the history is empty', () => {
    const { container } = render(<PriceChart history={[]} />)

    expect(container.querySelector('.recharts-surface')).not.toBeNull()
    expect(container.querySelectorAll('g.candle')).toHaveLength(0)
  })
})

describe('PriceChart chart types', () => {
  const selectMode = (label: string) =>
    fireEvent.click(screen.getByRole('button', { name: label }))

  it('draws candles only by default', () => {
    const { container } = render(<PriceChart history={history} />)

    expect(container.querySelectorAll('g.candle').length).toBeGreaterThan(0)
    expect(container.querySelector('.recharts-area-area')).toBeNull()
  })

  it('draws the closing-price area only in area mode', () => {
    const { container } = render(<PriceChart history={history} />)

    selectMode('Area')

    expect(container.querySelector('.recharts-area-area')).not.toBeNull()
    expect(container.querySelectorAll('g.candle')).toHaveLength(0)
  })

  it('draws area and candles on one chart in overlay mode', () => {
    const { container } = render(<PriceChart history={history} />)

    selectMode('Overlay')

    expect(container.querySelector('.recharts-area-area')).not.toBeNull()
    expect(container.querySelectorAll('g.candle')).toHaveLength(history.length)
    // Overlaid means one plot, not two.
    expect(container.querySelectorAll('.recharts-surface')).toHaveLength(1)
  })

  it('draws two synced panes in stacked mode', () => {
    const { container } = render(<PriceChart history={history} />)

    selectMode('Stacked')

    expect(container.querySelectorAll('.recharts-surface')).toHaveLength(2)
    expect(container.querySelector('.recharts-area-area')).not.toBeNull()
    expect(container.querySelectorAll('g.candle')).toHaveLength(history.length)
  })

  it('honours the initial chart type', () => {
    const { container } = render(<PriceChart history={history} defaultMode="area" />)

    expect(container.querySelector('.recharts-area-area')).not.toBeNull()
    expect(container.querySelectorAll('g.candle')).toHaveLength(0)
  })
})
