import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PeriodSelector from './PeriodSelector'

describe('PeriodSelector', () => {
  it('reflects the active period', () => {
    render(<PeriodSelector period="1M" onSelect={() => {}} />)

    expect(screen.getByRole('combobox', { name: /chart range/i })).toHaveValue('1M')
  })

  it('calls onSelect with the picked period', () => {
    const onSelect = vi.fn()
    render(<PeriodSelector period="1M" onSelect={onSelect} />)

    fireEvent.change(screen.getByRole('combobox', { name: /chart range/i }), {
      target: { value: '6M' },
    })

    expect(onSelect).toHaveBeenCalledWith('6M')
  })

  it('disables the selector while loading', () => {
    render(<PeriodSelector period="1M" onSelect={() => {}} disabled />)

    expect(screen.getByRole('combobox', { name: /chart range/i })).toBeDisabled()
  })
})
