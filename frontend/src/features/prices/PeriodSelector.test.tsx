import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PeriodSelector from './PeriodSelector'

describe('PeriodSelector', () => {
  it('marks the active period as pressed', () => {
    render(<PeriodSelector period="1M" onSelect={() => {}} />)

    expect(screen.getByRole('button', { name: '1M' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1Y' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('calls onSelect with the picked period', () => {
    const onSelect = vi.fn()
    render(<PeriodSelector period="1M" onSelect={onSelect} />)

    fireEvent.click(screen.getByRole('button', { name: '6M' }))

    expect(onSelect).toHaveBeenCalledWith('6M')
  })

  it('disables the buttons while loading', () => {
    render(<PeriodSelector period="1M" onSelect={() => {}} disabled />)

    expect(screen.getByRole('button', { name: '1D' })).toBeDisabled()
  })
})
