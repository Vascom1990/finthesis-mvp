import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import SegmentedControl from './SegmentedControl'
import type { SegmentedOption } from './SegmentedControl'

const options: readonly SegmentedOption<'annual' | 'quarterly'>[] = [
  { value: 'annual', label: 'Annual' },
  { value: 'quarterly', label: 'Quarterly' },
]

function renderControl({ disabled = false } = {}) {
  const onSelect = vi.fn()
  render(
    <SegmentedControl
      options={options}
      value="annual"
      onSelect={onSelect}
      ariaLabel="Period type"
      disabled={disabled}
    />,
  )
  return { onSelect }
}

describe('SegmentedControl', () => {
  it('groups the buttons under its aria-label', () => {
    renderControl()

    const group = screen.getByRole('group', { name: 'Period type' })
    expect(within(group).getAllByRole('button')).toHaveLength(2)
  })

  it('labels the buttons by label, not by value', () => {
    renderControl()

    expect(screen.getByRole('button', { name: 'Quarterly' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'quarterly' })).not.toBeInTheDocument()
  })

  it('marks only the selected option as pressed', () => {
    renderControl()

    expect(screen.getByRole('button', { name: 'Annual' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Quarterly' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('reports the picked option by value', () => {
    const { onSelect } = renderControl()

    fireEvent.click(screen.getByRole('button', { name: 'Quarterly' }))

    expect(onSelect).toHaveBeenCalledWith('quarterly')
  })

  it('disables every option while disabled', () => {
    const { onSelect } = renderControl({ disabled: true })

    const quarterly = screen.getByRole('button', { name: 'Quarterly' })
    expect(screen.getByRole('button', { name: 'Annual' })).toBeDisabled()
    expect(quarterly).toBeDisabled()

    fireEvent.click(quarterly)
    expect(onSelect).not.toHaveBeenCalled()
  })
})
