import { describe, it, expect } from 'vitest'
import {
  DEFAULT_MONEY,
  currencySymbol,
  formatCurrency,
  formatCompactCurrency,
  formatAxisCurrency,
  formatDate,
  formatFileSize,
  toDateTimeLocal,
  fromDateTimeLocal,
  initials,
} from '@/lib/format'

// Intl uses a non-breaking space between the symbol/code and the number.
const norm = (s) => s.replace(/\s/g, ' ')

const INR = { currency: 'INR', locale: 'en-IN' }
const USD = { currency: 'USD', locale: 'en-US' }
const EUR_DE = { currency: 'EUR', locale: 'de-DE' }
const AED = { currency: 'AED', locale: 'en-AE' }

describe('DEFAULT_MONEY', () => {
  it('is INR with the en-IN number format', () => {
    expect(DEFAULT_MONEY).toEqual(INR)
  })
})

describe('formatCurrency', () => {
  it('uses the symbol and no decimals by default', () => {
    expect(norm(formatCurrency(1234567, INR))).toBe('₹12,34,567')
    expect(norm(formatCurrency(1234567, USD))).toBe('$1,234,567')
  })

  it('follows the number format, not the currency, for grouping', () => {
    expect(norm(formatCurrency(1234567, EUR_DE))).toBe('1.234.567 €')
    expect(norm(formatCurrency(1234567, { currency: 'USD', locale: 'en-IN' }))).toBe('$12,34,567')
  })

  it('rounds to the requested decimals', () => {
    expect(norm(formatCurrency(1200, INR, { decimals: 2 }))).toBe('₹1,200.00')
    expect(norm(formatCurrency(1200.5, USD, { decimals: 2 }))).toBe('$1,200.50')
  })

  it('can show the ISO code for PDFs', () => {
    expect(norm(formatCurrency(1234, INR, { display: 'code' }))).toBe('INR 1,234')
    expect(norm(formatCurrency(1234, USD, { display: 'code' }))).toBe('USD 1,234')
  })

  it('treats null, undefined and NaN as 0', () => {
    expect(norm(formatCurrency(null, INR))).toBe('₹0')
    expect(norm(formatCurrency(undefined, USD))).toBe('$0')
    expect(norm(formatCurrency(Number.NaN, INR))).toBe('₹0')
  })

  it('accepts numeric strings', () => {
    expect(norm(formatCurrency('2500', INR))).toBe('₹2,500')
  })
})

describe('formatCompactCurrency', () => {
  it('reads lakh and crore for en-IN', () => {
    expect(formatCompactCurrency(950, INR)).toBe('₹950')
    expect(formatCompactCurrency(1500, INR)).toBe('₹1.5K')
    expect(formatCompactCurrency(250000, INR)).toBe('₹2.5L')
    expect(formatCompactCurrency(25000000, INR)).toBe('₹2.5Cr')
    expect(formatCompactCurrency(-250000, INR)).toBe('-₹2.5L')
  })

  it('reads K and M for en-US', () => {
    expect(formatCompactCurrency(950, USD)).toBe('$950')
    expect(formatCompactCurrency(2500, USD)).toBe('$2.5K')
    expect(formatCompactCurrency(2500000, USD)).toBe('$2.5M')
  })

  it('treats null as 0', () => {
    expect(formatCompactCurrency(null, USD)).toBe('$0')
  })

  // The unit follows the rounded amount: 99,950 rounds to 100K, which is 1L.
  it('moves up a unit when rounding reaches it, for en-IN', () => {
    expect(formatCompactCurrency(999.4, INR)).toBe('₹999')
    expect(formatCompactCurrency(999.5, INR)).toBe('₹1K')
    expect(formatCompactCurrency(99949, INR)).toBe('₹99.9K')
    expect(formatCompactCurrency(99950, INR)).toBe('₹1L')
    expect(formatCompactCurrency(9994999, INR)).toBe('₹99.9L')
    expect(formatCompactCurrency(9995000, INR)).toBe('₹1Cr')
    expect(formatCompactCurrency(-99950, INR)).toBe('-₹1L')
  })

  it('moves up a unit when rounding reaches it, for en-US', () => {
    expect(formatCompactCurrency(999.4, USD)).toBe('$999')
    expect(formatCompactCurrency(999.5, USD)).toBe('$1K')
    expect(formatCompactCurrency(999949, USD)).toBe('$999.9K')
    expect(formatCompactCurrency(999950, USD)).toBe('$1M')
  })

  it('shows whole amounts below 1,000, never "-0"', () => {
    expect(formatCompactCurrency(12.34, USD)).toBe('$12')
    expect(formatCompactCurrency(-0.4, USD)).toBe('$0')
    expect(formatCompactCurrency(-0.4, INR)).toBe('₹0')
  })
})

describe('formatAxisCurrency', () => {
  it('shows whole amounts below 1,000, then the compact form', () => {
    expect(formatAxisCurrency(0, INR)).toBe('₹0')
    expect(formatAxisCurrency(750, INR)).toBe('₹750')
    expect(formatAxisCurrency(1500, INR)).toBe('₹1.5K')
    expect(formatAxisCurrency(-120000, INR)).toBe('-₹1.2L')
    expect(formatAxisCurrency(null, INR)).toBe('₹0')
    expect(formatAxisCurrency(120000, USD)).toBe('$120K')
    expect(formatAxisCurrency(0.001, USD)).toBe('$0')
    expect(formatAxisCurrency(999.5, USD)).toBe('$1K')
  })
})

describe('currencySymbol', () => {
  it('is the symbol the number format shows for the currency', () => {
    expect(currencySymbol(INR)).toBe('₹')
    expect(currencySymbol(USD)).toBe('$')
    expect(currencySymbol(EUR_DE)).toBe('€')
    expect(currencySymbol({ currency: 'GBP', locale: 'en-GB' })).toBe('£')
    expect(currencySymbol(AED)).toBe('AED')
  })
})

describe('formatDate', () => {
  const d = '2026-11-05T10:00:00'

  it('short: day month year', () => {
    expect(formatDate(d)).toBe('5 Nov 2026')
    expect(formatDate(d, 'short')).toBe('5 Nov 2026')
  })

  it('long: full month name', () => {
    expect(formatDate(d, 'long')).toBe('5 November 2026')
  })

  it('accepts Date objects', () => {
    expect(formatDate(new Date(2026, 10, 5), 'short')).toBe('5 Nov 2026')
  })

  it('returns a dash for empty or invalid values', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatDate(undefined, 'long')).toBe('—')
    expect(formatDate('', 'short')).toBe('—')
    expect(formatDate('not a date')).toBe('—')
  })

  it('range: both, one side, or none', () => {
    expect(formatDate({ start: '2026-11-05', end: '2026-12-01' }, 'range')).toBe(
      '5 Nov 2026 – 1 Dec 2026',
    )
    expect(formatDate({ start: '2026-11-05' }, 'range')).toBe('From 5 Nov 2026')
    expect(formatDate({ end: '2026-12-01' }, 'range')).toBe('Until 1 Dec 2026')
    expect(formatDate({}, 'range')).toBe('—')
    expect(formatDate(null, 'range')).toBe('—')
  })

  it('relative: compact time ago', () => {
    const ago = (ms) => new Date(Date.now() - ms).toISOString()
    expect(formatDate(ago(5_000), 'relative')).toBe('just now')
    expect(formatDate(ago(5 * 60_000), 'relative')).toBe('5m ago')
    expect(formatDate(ago(3 * 3_600_000), 'relative')).toBe('3h ago')
    expect(formatDate(ago(2 * 86_400_000), 'relative')).toBe('2d ago')
    expect(formatDate(null, 'relative')).toBe('—')
  })

  it('falls back to short for an unknown style', () => {
    expect(formatDate(d, 'nope')).toBe('5 Nov 2026')
  })
})

describe('formatFileSize', () => {
  it('formats bytes', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(null)).toBe('0 B')
    expect(formatFileSize(2457600)).toBe('2.3 MB')
    expect(formatFileSize(1024)).toBe('1 KB')
  })
})

describe('datetime-local pair', () => {
  it('round-trips an instant', () => {
    const iso = '2026-11-05T10:30:00.000Z'
    expect(fromDateTimeLocal(toDateTimeLocal(iso))).toBe(iso)
  })

  it('handles empty', () => {
    expect(toDateTimeLocal(null)).toBe('')
    expect(fromDateTimeLocal('')).toBeNull()
  })
})

describe('initials', () => {
  it('takes the first letters of up to two words', () => {
    expect(initials('Olivia Owner')).toBe('OO')
    expect(initials('olivia')).toBe('O')
    expect(initials('Mary Jane Watson')).toBe('MJ')
  })

  it('ignores extra whitespace', () => {
    expect(initials('  Adam   Admin  ')).toBe('AA')
  })

  it('respects max', () => {
    expect(initials('Mary Jane Watson', { max: 3 })).toBe('MJW')
    expect(initials('Mary Jane', { max: 1 })).toBe('M')
  })

  it('falls back to the email local part, then ?', () => {
    expect(initials('', { email: 'zed@example.com' })).toBe('Z')
    expect(initials(null, { email: 'jo.smith@example.com' })).toBe('JS')
    expect(initials('', {})).toBe('?')
    expect(initials(undefined)).toBe('?')
  })
})
