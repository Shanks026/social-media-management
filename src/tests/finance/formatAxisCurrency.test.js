import { formatAxisCurrency } from '@/lib/format'
import { describe, it, expect } from 'vitest'

const INR = { currency: 'INR', locale: 'en-IN' }

// B8: the finance chart's y-axis read "₹0.001k" on empty data.
describe('formatAxisCurrency', () => {
  it('shows whole amounts below 1,000 instead of a fraction of a thousand', () => {
    expect(formatAxisCurrency(0, INR)).toBe('₹0')
    expect(formatAxisCurrency(0.001, INR)).toBe('₹0')
    expect(formatAxisCurrency(1, INR)).toBe('₹1')
    expect(formatAxisCurrency(250, INR)).toBe('₹250')
  })

  it('switches to a trimmed compact form from 1,000', () => {
    expect(formatAxisCurrency(1000, INR)).toBe('₹1K')
    expect(formatAxisCurrency(1500, INR)).toBe('₹1.5K')
    expect(formatAxisCurrency(120000, INR)).toBe('₹1.2L')
  })

  it('uses the given currency', () => {
    expect(formatAxisCurrency(2000, { currency: 'USD', locale: 'en-US' })).toBe('$2K')
  })
})
